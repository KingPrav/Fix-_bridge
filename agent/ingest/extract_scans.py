"""A2: extract the image-only scanned reports with the xAI Grok vision API.

Needs XAI_API_KEY and GROK_VISION_MODEL in the environment (or .env).
Responses are cached in agent/ingest/cache/, so reruns cost nothing unless --refresh is passed.
Vision output is never "corrected" with the text twin; the twin is only used to measure accuracy.

  python -m agent.ingest.extract_scans            # extract + compare
  python -m agent.ingest.extract_scans --dry-run  # render pages only, no API calls
"""
from __future__ import annotations

import base64
import io
import json
import os
import sys
from pathlib import Path
from typing import Optional

import pypdfium2 as pdfium
from pydantic import BaseModel, Field, ValidationError

from agent.common import db
from agent.common.codes import URGENCY_TO_CODE, deficiency_code

SCAN_DIR = db.DATA_DIR / "docs" / "SIMULATED_scanned"
CACHE = Path(__file__).with_name("cache")
PAGES_TO_SEND = 2          # header, ratings and deficiency table are on page 1; remarks on page 2
REVIEW_BELOW = 0.8


class Header(BaseModel):
    bdept: Optional[str] = Field(None, description="BR. DEPT. NO., e.g. A-13-014")
    bin: Optional[str] = Field(None, description="B.I.N., 3 characters, e.g. 0FN")
    town: Optional[str] = None
    insp_type: Optional[str] = Field(None, description="e.g. ROUTINE or SPECIAL (POST-FLOOD)")
    insp_date: Optional[str] = Field(None, description="YYYY-MM-DD")


class Rating(BaseModel):
    item: str = Field(description="NBI item number: 58, 59, 60, 61 or 62")
    rating: Optional[str] = Field(None, description="0-9 or N, exactly as printed")
    page: int
    confidence: float


class Deficiency(BaseModel):
    component: Optional[str] = Field(None, description="DECK, SUPER, SUB, CHANNEL or CULVERT")
    element: Optional[str] = None
    description: Optional[str] = None
    qty: Optional[float] = None
    unit: Optional[str] = None
    severity: Optional[str] = Field(None, description="Minor, Moderate, Severe or Critical")
    urgency: Optional[str] = Field(None, description="Immediate, ASAP, Prioritize or Schedule")
    page: int
    confidence: float


class Extraction(BaseModel):
    header: Header
    ratings: list[Rating]
    deficiencies: list[Deficiency]


PROMPT = (
    "These are scanned pages of a Massachusetts bridge inspection field report. "
    "Transcribe only what is visible. If a value is unreadable, return null. Do not infer or guess. "
    "Return: the header (BR. DEPT. NO., B.I.N., city/town, inspection type, inspection date as YYYY-MM-DD); "
    "the CONDITION RATINGS rows for items 58-62; and every row of the DEFICIENCY SUMMARY table "
    "(component before the slash, element name, description, quantity, unit, severity, urgency). "
    "Give the page number (1-based) each row is on and your confidence 0-1 that the row is transcribed exactly."
)


def render(path: Path) -> list[bytes]:
    pdf = pdfium.PdfDocument(str(path))
    out = []
    for i in range(min(PAGES_TO_SEND, len(pdf))):
        img = pdf[i].render(scale=200 / 72).to_pil()
        buf = io.BytesIO()
        img.convert("RGB").save(buf, format="JPEG", quality=85)
        out.append(buf.getvalue())
    return out


def call_grok(images: list[bytes]) -> tuple[Extraction, str, str]:
    from openai import OpenAI

    key, model = os.environ.get("XAI_API_KEY"), os.environ.get("GROK_VISION_MODEL")
    if not key or not model:
        raise SystemExit("Set XAI_API_KEY and GROK_VISION_MODEL (see .env.example).")
    client = OpenAI(api_key=key, base_url=os.environ.get("XAI_BASE_URL", "https://api.x.ai/v1"))
    content = [{"type": "text", "text": PROMPT}] + [
        {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(b).decode(), "detail": "high"}}
        for b in images
    ]
    messages = [{"role": "user", "content": content}]
    schema = {"type": "json_schema", "json_schema": {"name": "inspection_extraction", "schema": Extraction.model_json_schema()}}
    last_err = None
    for attempt in range(2):
        resp = client.chat.completions.create(model=model, messages=messages, response_format=schema, temperature=0)
        raw = resp.choices[0].message.content or ""
        try:
            return Extraction.model_validate_json(raw), raw, model
        except ValidationError as e:  # one retry with the validation error
            last_err = e
            messages += [{"role": "assistant", "content": raw},
                         {"role": "user", "content": f"That JSON did not validate: {e}. Return corrected JSON only."}]
    raise RuntimeError(f"Grok output did not validate after retry: {last_err}")


def store(con, path: Path, ex: Extraction, model: str):
    rid = path.name
    h = ex.header
    bk = db.bridge_key(h.bdept, h.bin) if h.bdept and h.bin else None
    confs = [r.confidence for r in ex.ratings] + [d.confidence for d in ex.deficiencies]
    con.execute("DELETE FROM findings WHERE report_id=?", (rid,))
    con.execute(
        "INSERT OR REPLACE INTO reports (report_id, bdept, bin, bridge_key, town, insp_type, insp_date, file_path, "
        "source_label, is_prior, extract_method, extract_confidence) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (rid, h.bdept, h.bin, bk, (h.town or "").title() or None, h.insp_type, h.insp_date,
         str(path.relative_to(db.ROOT)) if path.is_relative_to(db.ROOT) else str(path),
         "SIMULATED", 0, "grok_vision", min(confs) if confs else None))
    for i, r in enumerate(ex.ratings, 1):
        review = int(r.confidence < REVIEW_BELOW or r.rating is None)
        con.execute(
            "INSERT INTO findings (finding_id, report_id, bridge_key, kind, item, rating, page, confidence, needs_review, raw_text) "
            "VALUES (?,?,?,?,?,?,?,?,?,?)",
            (f"{rid}#rating#{i}", rid, bk, "rating", r.item, r.rating, r.page, r.confidence, review, r.model_dump_json()))
    for i, d in enumerate(ex.deficiencies, 1):
        review = int(d.confidence < REVIEW_BELOW or None in (d.qty, d.unit, d.severity, d.urgency, d.description))
        con.execute(
            "INSERT INTO findings (finding_id, report_id, bridge_key, kind, item, element, description, qty, unit, "
            "severity_raw, urgency_raw, deficiency_code, urgency_code, page, confidence, needs_review, raw_text) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (f"{rid}#deficiency#{i}", rid, bk, "deficiency", d.component, d.element, d.description, d.qty, d.unit,
             d.severity, d.urgency, deficiency_code(d.severity, d.element, d.description) if d.severity else None,
             URGENCY_TO_CODE.get(d.urgency), d.page, d.confidence, review, d.model_dump_json()))


def compare(con, rid: str) -> tuple[int, int]:
    """Field-level match against the text twin. Returns (matched, total)."""
    twin = rid.replace("_SCANNED", "")
    got_r = dict(con.execute("SELECT item, rating FROM findings WHERE report_id=? AND kind='rating'", (rid,)).fetchall())
    want_r = dict(con.execute("SELECT item, rating FROM findings WHERE report_id=? AND kind='rating'", (twin,)).fetchall())
    matched = sum(got_r.get(k) == v for k, v in want_r.items())
    total = len(want_r)
    got_d = con.execute("SELECT qty, unit, severity_raw, urgency_raw FROM findings WHERE report_id=? AND kind='deficiency' ORDER BY finding_id", (rid,)).fetchall()
    want_d = con.execute("SELECT qty, unit, severity_raw, urgency_raw FROM findings WHERE report_id=? AND kind='deficiency' ORDER BY finding_id", (twin,)).fetchall()
    for i, w in enumerate(want_d):
        g = got_d[i] if i < len(got_d) else (None,) * 4
        matched += sum(a == b for a, b in zip(g, w))
        total += 4
    return matched, total


def run(refresh=False, dry_run=False):
    CACHE.mkdir(exist_ok=True)
    con = db.agent()
    files = sorted(SCAN_DIR.glob("*.pdf"))
    totals = [0, 0]
    for path in files:
        images = render(path)
        if dry_run:
            print(f"{path.name}: {len(images)} pages rendered ({sum(map(len, images)) // 1024} KB)")
            continue
        cache = CACHE / (path.stem + ".json")
        try:
            if cache.exists() and not refresh:
                cached = json.loads(cache.read_text())
                ex, raw, model = Extraction.model_validate(cached["extraction"]), json.dumps(cached["extraction"]), cached["model"]
            else:
                ex, raw, model = call_grok(images)
                cache.write_text(json.dumps({"model": model, "extraction": json.loads(raw)}, indent=1))
                db.audit(con, "agent", "system", "extract_scan", path.name, content=raw, model=model)
        except Exception as e:  # keep going; nothing is stored for a failed report
            print(f"{path.name}: FAILED ({type(e).__name__}: {e})")
            continue
        store(con, path, ex, model)
        m, t = compare(con, path.name)
        totals[0] += m
        totals[1] += t
        print(f"{path.name}: {len(ex.deficiencies)} deficiencies, match vs text twin {m}/{t} ({100 * m / max(t, 1):.0f}%)")
    con.commit()
    if not dry_run and totals[1]:
        print(f"Overall field match vs text twins: {totals[0]}/{totals[1]} ({100 * totals[0] / totals[1]:.1f}%)")


if __name__ == "__main__":
    try:
        from dotenv import load_dotenv
        load_dotenv(db.ROOT / ".env")
    except ImportError:
        pass
    run(refresh="--refresh" in sys.argv, dry_run="--dry-run" in sys.argv)
