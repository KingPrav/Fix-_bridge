"""Inspection-report PDFs -> deficiencies.json: one row per deficiency, each with its source file, page and method.

Text PDFs (docs/SIMULATED_inspection_reports, ..._prior) are read from their text layer. Image-only scans
(docs/SIMULATED_scanned) are read with OCR (rapidocr-onnxruntime, pip-only). Every scan in the dataset also has
a text twin, so the OCR rows are scored against the twin: that number says how far to trust OCR on real scans.

Row fields: bdept, bin, town, report_type, report_date, item, group (DECK/SUPER/SUB/CHANNEL/CULVERT), element,
description, qty, unit, severity (Minor/Moderate/Severe/Critical), urgency (Immediate/ASAP/Prioritize/Schedule),
source {file, page, method}.

Usage: python extract_reports.py <grokathon data/bridges dir> [--out deficiencies.json] [--no-ocr]
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
from pathlib import Path

import pypdf

GROUPS = "DECK|SUPER|SUB|CHANNEL|CULVERT"
ELEMENTS = ["Beams/girders", "Wearing surface", "Load rating", "Culvert barrel", "Abutments", "Piers", "Wingwalls",
            "Diaphragms", "Bearings", "Joints", "Railing", "Signs", "Channel", "Scour", "Deck"]
SEV = "Minor|Moderate|Severe|Critical"
URG = "Immediate|ASAP|Prioritize|Schedule"
TAIL = re.compile(rf"(\d[\d,]*)\s*(SF|LF|EA|CY|SY)\s+({SEV})\s+({URG})\s*$")
HEAD = re.compile(rf"^(\d+)\s+({GROUPS})\s*/\s*(.*)$")
NAME = re.compile(r"^([A-Z]-\d{2}-\d{3})_(\w{3})_(.+?)_(routine|special)_(\d{4}-\d{2}-\d{2})")


def meta(path: Path) -> dict:
    m = NAME.match(path.name)
    return {"bdept": m.group(1), "bin": m.group(2), "town": m.group(3).replace("_", " "),
            "report_type": m.group(4), "report_date": m.group(5)}


def split_element(rest: str) -> tuple[str, str]:
    for e in ELEMENTS:
        if rest.startswith(e):
            return e, rest[len(e):].strip()
    first, _, desc = rest.partition(" ")
    return first, desc


def parse_text(path: Path) -> list[dict]:
    pages = [p.extract_text() or "" for p in pypdf.PdfReader(path).pages]
    rows = []
    for pno, text in enumerate(pages, 1):
        m = re.search(r"DEFICIENCY SUMMARY(.*?)(?:Severity:|\Z)", text, re.S)
        if not m:
            continue
        buf = None
        for line in m.group(1).splitlines():
            line = line.strip()
            if not line or line.startswith("# COMPONENT"):
                continue
            h = HEAD.match(line)
            if h and buf is None:
                buf = line
            elif buf is not None:
                buf += " " + line
            else:
                continue
            t = TAIL.search(buf)
            if t:
                h = HEAD.match(buf[:t.start()].strip())
                element, desc = split_element(h.group(3).strip())
                rows.append({"item": int(h.group(1)), "group": h.group(2), "element": element,
                             "description": desc.strip(), "qty": int(t.group(1).replace(",", "")),
                             "unit": t.group(2), "severity": t.group(3), "urgency": t.group(4),
                             "source": {"file": path.name, "page": pno, "method": "text"}})
                buf = None
    return rows


def parse_ocr(path: Path, ocr) -> list[dict]:
    """OCR drops spaces and scrambles token order inside a row, so rows are rebuilt from box positions: each row
    has exactly one quantity token (e.g. "258SF"); every other table token joins the quantity nearest it in y."""
    rows = []
    for pno, page in enumerate(pypdf.PdfReader(path).pages, 1):
        if not page.images:
            continue
        res, _ = ocr(page.images[0].data)
        toks = [{"t": r[1].strip(), "x": sum(p[0] for p in r[0]) / 4, "y": sum(p[1] for p in r[0]) / 4,
                 "h": abs(r[0][2][1] - r[0][0][1])} for r in (res or [])]
        top = next((k["y"] for k in toks if "DEFICIENCY" in k["t"].replace(" ", "").upper()), None)
        if top is None:
            continue
        bottom = next((k["y"] for k in toks if k["t"].replace(" ", "").startswith("Severity:") and k["y"] > top), 1e9)
        table = [k for k in toks if top < k["y"] < bottom and k["t"] not in
                 ("#", "COMPONENT/ELEMENT", "DESCRIPTION", "QTY", "SEVERITY", "URGENCY")]
        qty_re = re.compile(r"^(\d[\d,]*)\s*(SF|LF|EA|CY|SY)$")
        anchors = [k for k in table if qty_re.match(k["t"].replace(" ", ""))]
        if not anchors:
            continue
        near = lambda k: min(anchors, key=lambda a: abs(a["y"] - k["y"]))  # noqa: E731
        groups = {id(a): [] for a in anchors}
        for k in table:
            if k not in anchors:
                groups[id(near(k))].append(k)
        for i, a in enumerate(sorted(anchors, key=lambda a: a["y"]), 1):
            q = qty_re.match(a["t"].replace(" ", ""))
            mem = sorted(groups[id(a)], key=lambda k: (round(k["y"] / max(k["h"], 1)), k["x"]))
            comp = next((k for k in mem if re.match(rf"^({GROUPS})\s*/", k["t"].replace(" ", ""))), None)
            sev = next((k["t"] for k in mem if re.fullmatch(SEV, k["t"])), None)
            urg = next((k["t"] for k in mem if re.fullmatch(URG, k["t"])), None)
            if comp is None or sev is None or urg is None:
                continue
            grp, _, el = comp["t"].replace(" ", "").partition("/")
            match = difflib.get_close_matches(el, [e.replace(" ", "") for e in ELEMENTS], n=1, cutoff=0.6)
            element = next((e for e in ELEMENTS if match and e.replace(" ", "") == match[0]), el)
            desc = " ".join(k["t"] for k in mem if k is not comp and k["t"] not in (sev, urg)
                            and not re.fullmatch(r"\d{1,2}", k["t"]))
            rows.append({"item": i, "group": grp, "element": element, "description": desc,
                         "qty": int(q.group(1).replace(",", "")), "unit": q.group(2), "severity": sev,
                         "urgency": urg, "source": {"file": path.name, "page": pno, "method": "ocr"}})
        if rows:
            break
    return rows


def key(r):
    return (r["group"], r["element"].replace(" ", "").lower(), r["qty"], r["unit"], r["severity"], r["urgency"])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("data")
    ap.add_argument("--out", default="deficiencies.json")
    ap.add_argument("--no-ocr", action="store_true")
    a = ap.parse_args()
    docs = Path(a.data) / "docs"

    out, reports = [], []
    for folder, cycle in (("SIMULATED_inspection_reports", "current"), ("SIMULATED_inspection_reports_prior", "prior")):
        for f in sorted((docs / folder).glob("*.pdf")):
            rows = parse_text(f)
            reports.append({"file": f.name, "cycle": cycle, "rows": len(rows), **meta(f)})
            out += [{**meta(f), "cycle": cycle, **r} for r in rows]

    ocr_check = []
    if not a.no_ocr:
        from rapidocr_onnxruntime import RapidOCR
        ocr = RapidOCR()
        for f in sorted((docs / "SIMULATED_scanned").glob("*.pdf")):
            rows = parse_ocr(f, ocr)
            twin = f.name.replace("_SCANNED", "")
            truth = [r for r in out if r["source"]["file"] == twin]
            got, want = {key(r) for r in rows}, {key(r) for r in truth}
            ocr_check.append({"file": f.name, "twin": twin, "ocr_rows": len(rows), "text_rows": len(truth),
                              "matched": len(got & want), "missed": sorted(map(list, want - got)),
                              "spurious": sorted(map(list, got - want))})
            out += [{**meta(Path(twin)), "cycle": "scan", **r} for r in rows]

    Path(a.out).write_text(json.dumps({"deficiencies": out, "reports": reports, "ocr_check": ocr_check}, indent=1))
    cur = [r for r in out if r["cycle"] == "current"]
    print(f"{len(reports)} text reports -> {len(out)} rows ({len(cur)} from current reports)")
    by = {}
    for r in cur:
        by[r["urgency"]] = by.get(r["urgency"], 0) + 1
    print("current-report urgency:", by)
    if ocr_check:
        m = sum(c["matched"] for c in ocr_check)
        t = sum(c["text_rows"] for c in ocr_check)
        print(f"OCR: {len(ocr_check)} scans, {m}/{t} rows match their text twin exactly")
        for c in ocr_check:
            if c["missed"] or c["spurious"]:
                print("  ", c["file"], "missed", c["missed"], "spurious", c["spurious"])
    print("wrote", a.out)


if __name__ == "__main__":
    main()
