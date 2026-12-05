"""Read the real (PUBLIC) town inspection reports with Grok.

These PDFs have a text layer, but the form layout comes out scrambled, so regex does not work. We send the
page-tagged text to Grok with a strict schema. Everything it returns is marked needs_review=1: a real report
read by a model must be checked against the source page before anyone acts on it.

Only reports whose BR.DEPT matches one of our 200 bridges are stored. Run: python -m agent.ingest.extract_public
Needs XAI_API_KEY and GROK_TEXT_MODEL (or GROK_VISION_MODEL).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Optional

from pydantic import BaseModel, Field, ValidationError
from pypdf import PdfReader

from agent.common import db, grok
from agent.common.codes import URGENCY_TO_CODE, deficiency_code

PUBLIC_DIR = db.DATA_DIR / "docs" / "PUBLIC_inspection_reports"
CACHE = Path(__file__).with_name("cache")
MAX_CHARS = 60000
BDEPT_RE = re.compile(r"([A-Z])-(\d{2})-(\d{3})")
SEVERITY = {"M": "Minor", "S": "Severe", "C-S": "Critical", "C-H": "Critical"}
URGENCY = {"P": "Prioritize", "A": "ASAP", "I": "Immediate"}


class Rating(BaseModel):
    item: str = Field(description="NBI item number: 58, 59, 60, 61 or 62")
    rating: Optional[str] = Field(None, description="0-9 or N, exactly as printed")
    page: int
    quote: str = Field(description="The exact text the rating was read from")


class Deficiency(BaseModel):
    component: Optional[str] = Field(None, description="DECK, SUPER, SUB, CHANNEL or CULVERT")
    element: Optional[str] = None
    description: str
    qty: Optional[float] = None
    unit: Optional[str] = None
    code: Optional[str] = Field(None, description="Deficiency code as printed: M, S, C-S or C-H")
    urgency: Optional[str] = Field(None, description="Urgency as printed: P, A or I")
    page: int
    quote: str = Field(description="The exact text the deficiency was read from")


class Extraction(BaseModel):
    bdept: Optional[str] = Field(None, description="BR. DEPT. NO., e.g. A-13-015")
    bin: Optional[str] = Field(None, description="B.I.N., 3 characters")
    insp_type: Optional[str] = None
    insp_date: Optional[str] = Field(None, description="YYYY-MM-DD")
    team_leader: Optional[str] = None
    item_113_scour: Optional[str] = None
    ratings: list[Rating]
    deficiencies: list[Deficiency]
    recommendations: Optional[str] = None


PROMPT = """Below is the text layer of a real Massachusetts bridge inspection report, tagged [PAGE n].
The form layout is scrambled: labels and values may be out of order.
Extract only what the text states. If a value is not clearly there, return null. Never guess.
- Condition ratings for NBI items 58 (deck), 59 (superstructure), 60 (substructure), 61 (channel), 62 (culvert).
- Every listed deficiency with a MassDOT deficiency code (M, S, C-S, C-H) and urgency (P, A, I), as printed.
- For each rating and deficiency, the page number and a short exact quote from the text.
- The inspection type, date (YYYY-MM-DD), team leader, Item 113 scour code and the recommendations, if stated.

"""


def pdf_text(path: Path) -> str:
    out = []
    for i, p in enumerate(PdfReader(path).pages, 1):
        t = (p.extract_text() or "").strip()
        if t:
            out.append(f"[PAGE {i}]\n{t}")
    return "\n\n".join(out)[:MAX_CHARS]


def match_bridge(con, path: Path):
    m = BDEPT_RE.search(path.name)
    if not m:
        return None
    rows = con.execute("SELECT bridge_key FROM priorities WHERE bridge_key LIKE ?", ("".join(m.groups()) + "%",)).fetchall()
    return rows[0][0] if len(rows) == 1 else None


def call_grok(text: str):
    model = grok.model("text")
    msgs = [{"role": "user", "content": PROMPT + text}]
    schema = {"type": "json_schema", "json_schema": {"name": "public_report", "schema": Extraction.model_json_schema()}}
    err = None
    for _ in range(2):
        r = grok.client().chat.completions.create(model=model, messages=msgs, response_format=schema, temperature=0)
        raw = r.choices[0].message.content or ""
        try:
            return Extraction.model_validate_json(raw), raw, model
        except ValidationError as e:
            err = e
            msgs += [{"role": "assistant", "content": raw},
                     {"role": "user", "content": f"That JSON did not validate: {e}. Return corrected JSON only."}]
    raise RuntimeError(f"Grok output did not validate after retry: {err}")


def quote_found(quote: str, text: str) -> bool:
    """Cheap hallucination check: the quoted words must appear in the PDF text."""
    norm = lambda s: " ".join(s.lower().split())
    q = norm(quote)
    return bool(q) and q[:60] in norm(text)


def store(con, path: Path, key: str, ex: Extraction, text: str, model: str):
    rid = path.name
    con.execute("DELETE FROM findings WHERE report_id=?", (rid,))
    town = path.name.split("_")[0].title()
    con.execute(
        "INSERT OR REPLACE INTO reports (report_id, bdept, bin, bridge_key, town, insp_type, insp_date, file_path, "
        "source_label, is_prior, extract_method, extract_confidence, scour_113, team_leader, recommendations) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (rid, ex.bdept, ex.bin, key, town, ex.insp_type or "ROUTINE", ex.insp_date,
         str(path.relative_to(db.ROOT)) if path.is_relative_to(db.ROOT) else str(path),
         "PUBLIC", 0, "grok_text", None, ex.item_113_scour, ex.team_leader, ex.recommendations))
    for i, r in enumerate(ex.ratings, 1):
        ok = quote_found(r.quote, text)
        con.execute(
            "INSERT INTO findings (finding_id, report_id, bridge_key, kind, item, rating, page, confidence, needs_review, raw_text) "
            "VALUES (?,?,?,?,?,?,?,?,?,?)",
            (f"{rid}#rating#{i}", rid, key, "rating", r.item, r.rating, r.page, 0.7 if ok else 0.3, 1, r.quote))
    for i, d in enumerate(ex.deficiencies, 1):
        sev, urg = SEVERITY.get((d.code or "").upper()), URGENCY.get((d.urgency or "").upper())
        ok = quote_found(d.quote, text)
        con.execute(
            "INSERT INTO findings (finding_id, report_id, bridge_key, kind, item, element, description, qty, unit, "
            "severity_raw, urgency_raw, deficiency_code, urgency_code, page, confidence, needs_review, raw_text) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (f"{rid}#deficiency#{i}", rid, key, "deficiency", d.component, d.element, d.description, d.qty, d.unit,
             sev, urg, (d.code or "").upper() or (deficiency_code(sev, d.element, d.description) if sev else None),
             URGENCY_TO_CODE.get(urg) if urg else None, d.page, 0.7 if ok else 0.3, 1, d.quote))


def run(refresh=False):
    if not grok.ready("text"):
        raise SystemExit("Set XAI_API_KEY and GROK_TEXT_MODEL (or GROK_VISION_MODEL). See .env.example.")
    CACHE.mkdir(exist_ok=True)
    con = db.agent()
    for path in sorted(PUBLIC_DIR.glob("*.pdf")):
        key = match_bridge(con, path)
        if not key:
            print(f"{path.name}: not one of our bridges, skipped")
            continue
        text = pdf_text(path)
        cache = CACHE / (path.stem + ".public.json")
        try:
            if cache.exists() and not refresh:
                c = json.loads(cache.read_text())
                ex, model = Extraction.model_validate(c["extraction"]), c["model"]
            else:
                ex, raw, model = call_grok(text)
                cache.write_text(json.dumps({"model": model, "extraction": json.loads(raw)}, indent=1))
                db.audit(con, "agent", "system", "extract_public", path.name, content=raw, model=model)
        except Exception as e:
            print(f"{path.name}: FAILED ({type(e).__name__}: {e})")
            continue
        store(con, path, key, ex, text, model)
        if not ex.insp_date:
            print(f"  {path.name}: no inspection date found; rules will skip it until someone fills the date in")
        bad = sum(not quote_found(x.quote, text) for x in [*ex.ratings, *ex.deficiencies])
        print(f"{path.name} -> {key}: {len(ex.ratings)} ratings, {len(ex.deficiencies)} deficiencies, "
              f"{bad} quotes not found in the PDF text")
    con.commit()


if __name__ == "__main__":
    run(refresh="--refresh" in sys.argv)
