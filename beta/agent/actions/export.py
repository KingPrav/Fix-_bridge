"""Export an approved or signed draft as a PDF with its signature record and content hash.

The PDF is a copy for filing or sending. The audit log stays the record: the hash printed here must match it.
"""
from __future__ import annotations

import json

from fpdf import FPDF

from agent.common import db

TITLES = {
    "work_order": "Maintenance work order", "critical_deficiency_form": "Critical deficiency form (BIH 4.7)",
    "scour_113_reeval_request": "Item 113 scour re-evaluation request (BIH 4.5.9)",
    "si_a_correction": "SI&A inventory correction", "post_flood_inspection": "Post-flood special inspection request",
    "town_letter": "Letter to town", "small_bridge_program": "Small Bridge Program eligibility",
}
SKIP = {"summary", "finding", "crew_options", "cost_candidates", "cost_estimate", "bump_impact", "job_hours", "assumptions"}


def _txt(v) -> str:
    """fpdf core fonts are Latin-1 only."""
    s = v if isinstance(v, str) else json.dumps(v, default=str)
    return s.replace("…", "...").replace("–", "-").replace("—", "-").encode("latin-1", "replace").decode("latin-1")


def draft_pdf(con, draft_id: str) -> bytes:
    d = con.execute("SELECT * FROM drafts WHERE draft_id=?", (draft_id,)).fetchone()
    if not d or d["status"] not in ("approved", "signed"):
        raise ValueError("Only approved or signed drafts can be exported.")
    c = json.loads(d["content_json"])
    sig = con.execute("SELECT * FROM audit_log WHERE object_id=? AND action IN ('approved','signed') ORDER BY id DESC LIMIT 1",
                      (draft_id,)).fetchone()
    matches = sig is not None and sig["content_hash"] == db.sha256(c)
    asg = con.execute("SELECT * FROM assignments WHERE draft_id=?", (draft_id,)).fetchone()

    pdf = FPDF(format="Letter")
    pdf.set_auto_page_break(True, margin=18)
    pdf.add_page()
    w = pdf.epw

    def line(text, size=10, style="", h=5.5):
        pdf.set_font("Helvetica", style, size)
        pdf.multi_cell(w, h, _txt(text), new_x="LMARGIN", new_y="NEXT")

    def field(label, value):
        if value in (None, "", [], {}):
            return
        pdf.set_font("Helvetica", "B", 9)
        pdf.cell(48, 5.5, _txt(label))
        pdf.set_font("Helvetica", "", 9)
        pdf.multi_cell(w - 48, 5.5, _txt(value), new_x="LMARGIN", new_y="NEXT")

    label = c.get("source_label") or "SIMULATED"
    if "SIMULATED" in label.upper():
        pdf.set_text_color(170, 0, 0)
        line("SIMULATED DATA - hackathon demo, not a real inspection finding", 9, "B")
        pdf.set_text_color(0, 0, 0)
    line(TITLES.get(d["type"], d["type"]), 15, "B", 8)
    line(f"{c.get('bdept', '')} {c.get('bin', '')}  {c.get('town', '')}  {c.get('name', '')}", 11, "", 6)
    pdf.ln(2)
    line(c.get("summary", ""), 10)
    pdf.ln(2)
    for k, v in c.items():
        if k not in SKIP and not isinstance(v, (dict, list)):
            field(k.replace("_", " ").capitalize(), v)
    f = c.get("finding")
    if f:
        pdf.ln(1)
        field("Source", f"{f.get('report')}, page {f.get('page')}")
        field("Report text", f.get("text"))
    if c.get("job_hours"):
        field("Job size", f"about {c['job_hours']['hours']} h ({c['job_hours']['basis']})")
    if asg:
        field("Assigned", f"{asg['assignment_id']} to {asg['crew']}, {asg['planned_start']} to {asg['planned_end'] or '?'}")
    e = c.get("cost_estimate") or {}
    if "median" in e:
        field("Cost estimate", f"${e['low']:,.0f} - ${e['high']:,.0f} (median ${e['median']:,.0f}), MassDOT bid prices")
        for x in e["lines"]:
            field("", f"{x['item_no']} {x['item']}: {x['quantity']:g} {x['unit']} x ${x['unit_price_median']:,.2f}")
        for a in (e.get("assumptions") or {}).values():
            field("Assumption", f"{a['what']}: {a['value']:g} {a['unit']}")
        field("Excludes", e["excludes"])
    elif e.get("needs_estimator"):
        field("Cost estimate", f"Needs estimator: {e['needs_estimator']}")
    else:
        old = [x["estimate"] for x in c.get("cost_candidates") or [] if x.get("estimate")]
        if old:
            field("Cost estimate", f"${old[0]['low']:,.0f} - ${old[0]['high']:,.0f} (median ${old[0]['median']:,.0f})")

    pdf.ln(5)
    line("Signature record", 11, "B", 7)
    if sig:
        field("Action", sig["action"])
        field("By", f"{sig['actor']} ({sig['role']})")
        field("At", sig["ts"])
        det = json.loads(sig["detail_json"] or "{}")
        if det.get("scope"):
            field("Statement", det["scope"])
        field("Content SHA-256", sig["content_hash"])
        field("Hash check", "matches the audit log" if matches else "DOES NOT MATCH - content changed after signing")
    pdf.ln(3)
    line(f"Exported {db.now()} from audit log entry #{sig['id'] if sig else '-'}. "
         "The audit log is the record of truth; recompute the hash of the draft content to verify.", 8)
    return bytes(pdf.output())
