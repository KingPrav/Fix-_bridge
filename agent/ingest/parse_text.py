"""A1: deterministic parser for the text inspection PDFs (no LLM).

Reads SIMULATED_inspection_reports/ (current cycle) and SIMULATED_inspection_reports_prior/,
writes `reports` and `findings`. Every finding keeps its page number and the raw row text.
Inconsistent codes (e.g. Critical + ASAP) are stored exactly as written; the rules stage flags them.
"""
from __future__ import annotations

import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

from pypdf import PdfReader

from agent.common import db
from agent.common.codes import COMPONENTS, ELEMENTS, URGENCY_TO_CODE, deficiency_code

FOLDERS = [("SIMULATED_inspection_reports", 0), ("SIMULATED_inspection_reports_prior", 1)]

HEADER_RE = re.compile(r"^([A-Z]-\d\d-\d{3}) (\w{3}) (.+?) ([A-Z0-9]{15}) ([A-Z]{3} \d\d, \d{4}) (\d\d)$")
OWNER_RE = re.compile(r"^(.*?) (\d+) (\d+) (\d+) ([A-Z]) ([0-9N])$")
RATING_RE = re.compile(r"^(5[89]|6[012]) (.+?) ([0-9N]) ([A-Z][A-Z ]*)$")
ROW_START_RE = re.compile(r"^(\d+) (%s) / " % "|".join(COMPONENTS))
ROW_RE = re.compile(
    r"^(\d+) (%s) / (.*) (\d+(?:\.\d+)?) ([A-Z]{1,4}) (Minor|Moderate|Severe|Critical) (Immediate|ASAP|Prioritize|Schedule)$"
    % "|".join(COMPONENTS)
)
ELEMENTS_BY_LENGTH = sorted(ELEMENTS, key=len, reverse=True)


def split_element(text: str):
    for el in ELEMENTS_BY_LENGTH:
        if text.startswith(el + " "):
            return el, text[len(el) + 1:].strip()
    return None, text.strip()


def parse_report(path: Path, is_prior: int):
    pages = [p.extract_text() or "" for p in PdfReader(path).pages]
    lines_by_page = [[l.rstrip() for l in t.split("\n")] for t in pages]
    p1 = lines_by_page[0]
    rid = path.name
    problems = []

    def after(label, lines):
        for i, l in enumerate(lines):
            if l.startswith(label):
                return lines[i + 1] if i + 1 < len(lines) else None
        return None

    insp_type = next((l for l in p1 if l.endswith("INSPECTION") and not l.startswith(("MASSACHUSETTS", "SYNTHETIC"))), None)
    m = HEADER_RE.match(after("BR. DEPT. NO.", p1) or "")
    if not m:
        raise ValueError(f"{rid}: header line not recognised")
    bdept, bin_, town, _struct_no, date_txt, _dist = m.groups()
    insp_date = datetime.strptime(date_txt.title(), "%b %d, %Y").date().isoformat()
    om = OWNER_RE.match(after("22 - OWNER", p1) or "")
    team = after("TEAM LEADER", p1)

    report = dict(
        report_id=rid, bdept=bdept, bin=bin_, bridge_key=db.bridge_key(bdept, bin_), town=town.title(),
        insp_type=(insp_type or "").replace(" INSPECTION", "").title() or None, insp_date=insp_date,
        file_path=str(path.relative_to(db.ROOT)) if path.is_relative_to(db.ROOT) else str(path),
        source_label="SIMULATED", is_prior=is_prior, extract_method="regex",
        owner_text=om.group(1) if om else None, adt=int(om.group(2)) if om else None,
        status_041=om.group(5) if om else None, scour_113=om.group(6) if om else None,
        team_leader=" ".join(team.split()[:3]) if team else None,
    )

    findings = []
    # Ratings and the deficiency table: scan all pages, remembering the page each row came from.
    in_ratings = in_table = False
    row_buf, row_page = [], None
    deficiency_rows = []
    for pno, lines in enumerate(lines_by_page, start=1):
        for l in lines:
            if l.startswith("ITEM COMPONENT RATING CONDITION"):
                in_ratings = True
                continue
            if in_ratings:
                rm = RATING_RE.match(l)
                if rm:
                    findings.append(dict(kind="rating", item=rm.group(1), element=rm.group(2).title(),
                                         rating=rm.group(3), description=rm.group(4).title(),
                                         page=pno, raw_text=l))
                    continue
                if l.startswith("DEFICIENCY SUMMARY"):
                    in_ratings = False
            if l.startswith("# COMPONENT / ELEMENT"):
                in_table = True
                continue
            if in_table:
                if l.startswith("Severity: Minor") or l.startswith("SYNTHETIC - NOT A REAL") or l.startswith("SIMULATED report for"):
                    if l.startswith("Severity: Minor"):
                        in_table = False
                    continue
                if ROW_START_RE.match(l):
                    if row_buf:
                        deficiency_rows.append((" ".join(row_buf), row_page))
                    row_buf, row_page = [l], pno
                elif row_buf:
                    row_buf.append(l)
        if not in_table and row_buf:
            deficiency_rows.append((" ".join(row_buf), row_page))
            row_buf = []
    if row_buf:
        deficiency_rows.append((" ".join(row_buf), row_page))

    for text, pno in deficiency_rows:
        dm = ROW_RE.match(text)
        if not dm:
            problems.append(f"{rid} p{pno}: unparsed row: {text}")
            findings.append(dict(kind="deficiency", item=None, element=None, description=text, page=pno,
                                 raw_text=text, confidence=0.0, needs_review=1))
            continue
        _n, comp, rest, qty, unit, sev, urg = dm.groups()
        element, desc = split_element(rest)
        conf, review = (1.0, 0) if element else (0.7, 1)
        findings.append(dict(
            kind="deficiency", item=comp, element=element, description=desc, qty=float(qty), unit=unit,
            severity_raw=sev, urgency_raw=urg, deficiency_code=deficiency_code(sev, element, desc),
            urgency_code=URGENCY_TO_CODE[urg], page=pno, raw_text=text, confidence=conf, needs_review=review,
        ))

    # Recommendations block (free text, kept for the engineer).
    full = "\n".join("\n".join(ls) for ls in lines_by_page)
    rec = re.search(r"RECOMMENDATIONS\n(.*?)(?:\nSYNTHETIC - NOT A REAL|\nPHOTO LOG|$)", full, re.S)
    report["recommendations"] = rec.group(1).strip() if rec else None
    report["extract_confidence"] = min([f.get("confidence", 1.0) for f in findings] or [1.0])
    return report, findings, problems


def run(verbose=True):
    con = db.agent()
    con.execute("DELETE FROM findings WHERE report_id IN (SELECT report_id FROM reports WHERE extract_method='regex')")
    con.execute("DELETE FROM reports WHERE extract_method='regex'")
    all_problems = []
    n_reports = 0
    for folder, is_prior in FOLDERS:
        for path in sorted((db.DATA_DIR / "docs" / folder).glob("*.pdf")):
            report, findings, problems = parse_report(path, is_prior)
            all_problems += problems
            cols = ",".join(report)
            con.execute(f"INSERT OR REPLACE INTO reports ({cols}) VALUES ({','.join('?' * len(report))})", list(report.values()))
            counters = Counter()
            for f in findings:
                counters[f["kind"]] += 1
                f.update(finding_id=f"{report['report_id']}#{f['kind']}#{counters[f['kind']]}",
                         report_id=report["report_id"], bridge_key=report["bridge_key"])
                f.setdefault("confidence", 1.0)
                f.setdefault("needs_review", 0)
                cols = ",".join(f)
                con.execute(f"INSERT OR REPLACE INTO findings ({cols}) VALUES ({','.join('?' * len(f))})", list(f.values()))
            n_reports += 1
    db.audit(con, "agent", "system", "parse_text_reports", "reports", detail={"reports": n_reports, "problems": len(all_problems)})
    con.commit()
    if verbose:
        for p in all_problems:
            print("  NEEDS REVIEW:", p)
    acceptance(con, verbose)
    return con


def acceptance(con, verbose=True):
    q = lambda sql, *a: con.execute(sql, a).fetchall()
    cur = q("SELECT COUNT(*) FROM reports WHERE extract_method='regex' AND is_prior=0")[0][0]
    pri = q("SELECT COUNT(*) FROM reports WHERE extract_method='regex' AND is_prior=1")[0][0]
    pairs = dict(((r[0], r[1]), r[2]) for r in q(
        "SELECT severity_raw, urgency_raw, COUNT(*) FROM findings f JOIN reports r USING(report_id) "
        "WHERE r.is_prior=0 AND r.extract_method='regex' AND kind='deficiency' GROUP BY 1,2"))
    if verbose:
        print(f"Parsed {cur} current + {pri} prior reports")
        for k, v in sorted(pairs.items(), key=lambda kv: -kv[1]):
            print(f"  {k[0]:>8} / {k[1]:<10} {v}")
    expected = {("Critical", "Immediate"): 7, ("Critical", "ASAP"): 2, ("Minor", "Immediate"): 1,
                ("Severe", "ASAP"): 83, ("Moderate", "Prioritize"): 97, ("Minor", "Schedule"): 116,
                ("Severe", "Prioritize"): 1}
    assert cur == 61 and pri == 29, f"expected 61 current + 29 prior, got {cur} + {pri}"
    for k, v in expected.items():
        assert pairs.get(k) == v, f"{k}: expected {v}, got {pairs.get(k)}"
    bad = q("SELECT report_id, COUNT(*) FROM findings WHERE kind='rating' GROUP BY 1 HAVING COUNT(*)!=5")
    assert not bad, f"reports without exactly 5 ratings: {bad}"
    ash = "A-13-001_0KB_Ashfield_special_2026-08-07.pdf"
    r = dict(q("SELECT item, rating FROM findings WHERE report_id=? AND kind='rating'", ash))
    assert r.get("60") == "4" and r.get("61") == "3", f"Ashfield ratings wrong: {r}"
    scour = q("SELECT qty, unit FROM findings WHERE report_id=? AND element='Scour' AND severity_raw='Critical' AND urgency_raw='Immediate'", ash)
    assert scour and scour[0][0] == 18 and scour[0][1] == "LF", f"Ashfield scour row wrong: {scour}"
    missing = q("SELECT DISTINCT bridge_key FROM reports WHERE bridge_key NOT IN (SELECT substr(STRUCTURE_NUMBER_008,1,9) FROM src.derived_bridges)")
    assert not missing, f"bridge keys not in derived_bridges: {missing}"
    assert not q("SELECT 1 FROM findings WHERE page IS NULL OR raw_text IS NULL"), "findings without page or raw text"
    if verbose:
        print("A1 acceptance checks passed")


if __name__ == "__main__":
    run(verbose="-q" not in sys.argv)
