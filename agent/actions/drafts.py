"""C: turn flags into drafts an engineer can approve. Nothing here is ever sent.

Crew choice follows the crews calendar (in-house crews cannot do structural steel, bearing replacement or scour work),
the winter restriction (no in-house deck concrete or joint work Dec 1 - Mar 31) and crew availability.
Costs come only from real MassDOT bid prices in derived_unit_costs; no matching item means "needs estimator".
Drafts that an engineer already acted on are never overwritten.
"""
from __future__ import annotations

import json
import statistics
import sys
from datetime import date, timedelta

from agent.common import db
from agent.actions import crews as crewlib
from agent.common.codes import MUNICIPAL_OWNERS, RATING_ITEMS, bridge_name

# Elements an in-house crew can repair (from CAN_DO); everything else, and every Critical finding, goes to the contractor.
IN_HOUSE_ELEMENTS = {"Wearing surface", "Deck", "Joints", "Railing", "Signs"}
WINTER_SENSITIVE = {"Wearing surface", "Deck", "Joints"}   # deck concrete or joint work

# Element -> bid-item keywords (matched against derived_unit_costs.item_description).
COST_ITEMS = {
    "Scour": ["BRIDGE RIPRAP", "DUMPED RIPRAP"],
    "Channel": ["BRIDGE RIPRAP", "DUMPED RIPRAP"],
    "Beams/girders": ["STRUCTURAL STEEL REPAIRS", "MISCELLANEOUS STEEL REPAIRS", "TEMPORARY SHORING"],
    "Diaphragms": ["STRUCTURAL STEEL REPAIRS", "MISCELLANEOUS STEEL REPAIRS"],
    "Bearings": ["JACKING AND SHORING", "ANCHOR BOLT CORRECTIVE ACTION AT BEARINGS"],
    "Railing": ["GUARDRAIL, TL-2 (SINGLE FACED)", "GUARDRAIL, TL-3 (SINGLE FACED)", "TRANSITION TO BRIDGE RAIL"],
    "Wearing surface": ["HMA FOR PATCHING", "TEMPORARY ASPHALT PATCHING"],
    "Deck": ["RAPID HARDENING CEMENTITIOUS PRODUCTS", "REINFORCED CONCRETE DECK EXCAVATION (PARTIAL DEPTH)"],
    "Joints": ["SAWING AND SEALING JOINTS IN ASPHALT PAVEMENT AT BRIDGE"],
    "Abutments": ["RAPID HARDENING CEMENTITIOUS PRODUCTS"],
    "Piers": ["RAPID HARDENING CEMENTITIOUS PRODUCTS"],
    "Load rating": ["TRAFFIC SIGN REMOVED AND RESET"],
    "Signs": ["TRAFFIC SIGN REMOVED AND RESET"],
}
# Finding unit -> (bid unit, factor) where a direct total is meaningful.
UNIT_COMPAT = {("LF", "FT"): 1.0, ("EA", "EA"): 1.0, ("SF", "SY"): 1 / 9, ("SY", "SY"): 1.0, ("SF", "SF"): 1.0}


def in_winter(d: date) -> bool:
    return d.month in (12, 1, 2, 3)


def crews(con, district):
    return {r["CREW"]: r for r in con.execute(
        "SELECT * FROM src.simulated_crews_calendar WHERE CREW LIKE ?", (f"D{int(district)}-%",))}


def cost(con, element, qty, unit):
    out = []
    for kw in COST_ITEMS.get(element, []):
        rows = con.execute("SELECT item_no, item_description, unit, low_bid_unit, avg_other_bids_unit, office_estimate_unit, source_pdf "
                           "FROM src.derived_unit_costs WHERE item_description LIKE ?", (kw + "%",)).fetchall()
        if not rows:
            continue
        lows = [float(r["low_bid_unit"]) for r in rows if r["low_bid_unit"]]
        item = {"item_no": rows[0]["item_no"], "description": rows[0]["item_description"], "unit": rows[0]["unit"],
                "low_bid_unit_range": [min(lows), max(lows)] if lows else None,
                "low_bid_unit_median": statistics.median(lows) if lows else None,
                "contracts": sorted({r["source_pdf"] for r in rows})}
        factor = UNIT_COMPAT.get((unit, rows[0]["unit"]))
        if factor and qty and lows:
            q = qty * factor
            item["estimate"] = {"quantity": round(q, 1), "unit": rows[0]["unit"],
                                "low": round(q * min(lows)), "median": round(q * statistics.median(lows)), "high": round(q * max(lows))}
        out.append(item)
    return out


def crew_plan(con, b, f):
    district = b["HIGHWAY_DISTRICT_002"]
    cs = crews(con, district)
    contractor = f"D{int(district)}-CONTRACTOR"
    crit = f["severity_raw"] == "Critical"
    if crit or f["element"] not in IN_HOUSE_ELEMENTS:
        why = ("Critical finding: on-call contract crew for structural repair / emergency shoring" if crit else
               f"{f['element']} work is on the in-house crews' CANNOT_DO list (contract required)")
        options = [contractor]
    else:
        why = f"{f['element']} work is within in-house crew capability"
        options = sorted(c for c in cs if "CONTRACTOR" not in c)
    plans = []
    for c in options:
        crew = cs.get(c)
        if not crew:
            continue
        booked = date.fromisoformat(crew["BOOKED_THROUGH"])
        start = max(db.TODAY, booked + timedelta(days=1))
        note = None
        if crit:
            start = db.TODAY
            if booked >= db.TODAY:
                note = (f"Calendar shows {c} booked through {booked}. Critical work cannot wait: the District Bridge Engineer "
                        f"must reprioritize this crew's booked work or use emergency contracting.")
        elif "CONTRACTOR" not in c and f["element"] in WINTER_SENSITIVE and in_winter(start):
            note = "Winter restriction: no in-house deck concrete or joint work Dec 1 - Mar 31"
            start = date(start.year if start.month <= 3 else start.year + 1, 4, 1)
        elif "CONTRACTOR" in c and f["element"] in WINTER_SENSITIVE | {"Abutments", "Piers"} and in_winter(start):
            note = "Concrete placement only with cold-weather protection"
        plans.append({"crew": c, "earliest_start": start.isoformat(), "crew_size": crew["CREW_SIZE"],
                      "hours_per_week": crew["HOURS_PER_WEEK_AVAILABLE"], "note": note})
    if not plans:
        plans.append({"crew": None, "note": f"No crew for district {district} in the crews calendar; assign manually"})
    return why, plans


def finding(con, fid):
    return con.execute("SELECT f.*, r.insp_date, r.insp_type, r.town, r.bdept, r.file_path, r.source_label FROM findings f "
                       "JOIN reports r USING(report_id) WHERE finding_id=?", (fid,)).fetchone()


def source(f):
    return {"report": f["report_id"], "page": f["page"], "finding_id": f["finding_id"], "text": f["raw_text"]}


def build(con):
    drafts = []
    flags = con.execute("SELECT * FROM flags WHERE status='open'").fetchall()
    by_bridge = {}
    for fl in flags:
        by_bridge.setdefault(fl["bridge_key"], []).append(fl)

    for key, fls in by_bridge.items():
        b = con.execute("SELECT * FROM src.derived_bridges WHERE substr(STRUCTURE_NUMBER_008,1,9)=?", (key,)).fetchone()
        name = bridge_name(b)
        municipal = b["OWNER_022"] in MUNICIPAL_OWNERS
        base = {"bridge": key, "bdept": f"{key[0]}-{key[1:3]}-{key[3:6]}", "bin": key[6:], "town": b["TOWN"], "name": name,
                "owner_code": b["OWNER_022"], "district": b["HIGHWAY_DISTRICT_002"], "source_label": "real NBI bridge; see each finding for report label"}

        # 1. Work orders for Critical / Severe-ASAP findings with no covering order (R5)
        for fl in [x for x in fls if x["rule_id"] == "R5"]:
            f = finding(con, fl["finding_id"])
            crit = f["severity_raw"] == "Critical"
            why, plans = crew_plan(con, b, f)
            contract = any("CONTRACTOR" in (p["crew"] or "") for p in plans)
            costs = cost(con, f["element"], f["qty"], f["unit"])
            hours = crewlib.job_hours(f["element"], crit)
            for p in plans:
                if p.get("crew"):
                    bl = crewlib.backlog(con, p["crew"])
                    p["backlog"] = {k: bl[k] for k in ("queued_orders", "queued_hours", "weeks_of_work", "winter_deferred_orders")}
            bump = crewlib.bump_impact(con, plans[0]["crew"], hours["hours"]) if crit and hours and plans[0].get("crew") else None
            content = {**base, "source_label": f["source_label"], "job_hours": hours, "bump_impact": bump,
                       "summary": f"{'EMERGENCY ' if crit else ''}Repair {f['element'] or f['item']}: {f['description']} "
                                  f"({f['qty']:g} {f['unit']}).",
                       "finding": source(f), "severity": f["severity_raw"], "urgency": f["urgency_raw"],
                       "crew_reason": why, "crew_options": plans, "cost_candidates": costs or None,
                       "cost_note": None if any("estimate" in c for c in costs) else "needs estimator (no bid item with a matching unit)",
                       "assumptions": ["Crew D1-BRG3 appears in work orders but not in the crews calendar, so it is never assigned"]
                       if b["HIGHWAY_DISTRICT_002"] == "01" else []}
            level = "formal_signature" if (crit or contract) else "quick_confirm"
            drafts.append(dict(draft_id=f"WO-{fl['finding_id']}", type="work_order", flag_ids=[fl["flag_id"]],
                               content=content, approval_level=level, required_role="District Bridge Engineer", bridge_key=key))

        # 2. Critical Deficiency Activity Log / Verification Form (BIH 4.7.1, Attachment 4-13) per Critical finding
        crit_fids = {x["finding_id"] for x in fls if x["rule_id"] in ("R1", "R5") and x["finding_id"]}
        for fid in sorted(crit_fids):
            f = finding(con, fid)
            if f["severity_raw"] != "Critical":
                continue
            due = date.fromisoformat(f["insp_date"]) + timedelta(days=30)
            content = {**base,
                       "summary": f"Critical deficiency ({f['deficiency_code']}/I): {f['element']} - {f['description']}",
                       "finding": source(f), "reported_on": f["insp_date"], "follow_up_due": due.isoformat(),
                       "overdue_days": max(0, (db.TODAY - due).days),
                       "coded_urgency_in_report": f["urgency_raw"],
                       "notify": ["District Bridge Engineer", "Area Bridge Inspection Engineer", "Bridge Inspection Engineer (copy to FHWA)"]
                       + (["Municipal officials in charge (BIH 4.7.2)"] if municipal else []),
                       "form": "Critical Deficiency Activity Log / Verification Form (BIH Attachment 4-13)"}
            drafts.append(dict(draft_id=f"CDF-{fid}", type="critical_deficiency_form",
                               flag_ids=[x["flag_id"] for x in fls if x["finding_id"] == fid],
                               content=content, approval_level="formal_signature", required_role="DBIE", bridge_key=key))

        # 3. Item 113 re-evaluation request (BIH 4.5.9, Attachment 4-2)
        r4 = [x for x in fls if x["rule_id"] == "R4"]
        if r4:
            ev = [json.loads(x["evidence_json"]) for x in r4]
            content = {**base, "summary": f"Request re-evaluation of Item 113 (currently {ev[0]['scour_113']}) based on documented scour.",
                       "evidence": [e["source"] for e in ev], "current_item_113": ev[0]["scour_113"],
                       "form": "Bridge Scour - Item 113 Re-evaluation Form (BIH Attachment 4-2)", "route_to": "Area Bridge Inspection Engineer"}
            drafts.append(dict(draft_id=f"S113-{key}", type="scour_113_reeval_request", flag_ids=[x["flag_id"] for x in r4],
                               content=content, approval_level="formal_signature", required_role="DBIE", bridge_key=key))

        # 4. SI&A (inventory) correction (BIH 4.10.3 / 4.11)
        r2 = [x for x in fls if x["rule_id"] == "R2"]
        if r2:
            changes = []
            for x in r2:
                e = json.loads(x["evidence_json"])
                changes.append({"item": e["item"], "field": e["inventory_column"], "from": e["inventory"], "to": e["report"],
                                "source": e["source"]})
            content = {**base, "summary": "Update inventory condition ratings to match the latest inspection report.",
                       "changes": changes, "note": "Entered in 4D only after DBIE approval of the report (BIH 4.11)."}
            drafts.append(dict(draft_id=f"SIA-{key}", type="si_a_correction", flag_ids=[x["flag_id"] for x in r2],
                               content=content, approval_level="formal_signature", required_role="DBIE", bridge_key=key))

        # 5. Post-flood inspection request (R6)
        r6 = [x for x in fls if x["rule_id"] == "R6"]
        if r6:
            ev = json.loads(r6[-1]["evidence_json"])
            content = {**base, "summary": "Schedule a post-flood (special) inspection, including channel and scour checks.",
                       "floods": ev["floods"], "scour_113": ev["scour_113"]}
            drafts.append(dict(draft_id=f"PFI-{key}", type="post_flood_inspection", flag_ids=[x["flag_id"] for x in r6],
                               content=content, approval_level="quick_confirm", required_role="DBIE", bridge_key=key))

        # 6. Letter to the town for municipal bridges with critical findings (BIH 4.7.2, Attachment 4-14)
        if municipal and any(x["severity"] == "critical" for x in fls):
            content = {**base, "summary": f"Notify {b['TOWN']} of critical deficiencies on its bridge and required follow-up.",
                       "critical_flags": [x["message"] for x in fls if x["severity"] == "critical"],
                       "signature_block": "District Highway Director", "cc": ["Bridge Inspection Engineer"]}
            drafts.append(dict(draft_id=f"TL-{key}", type="town_letter", flag_ids=[x["flag_id"] for x in fls if x["severity"] == "critical"],
                               content=content, approval_level="formal_signature", required_role="District Highway Director", bridge_key=key))

        # 7. Small Bridge Program eligibility (town-owned, 10-20 ft span) - information only
        span = float(b["MAX_SPAN_LEN_MT_048"] or 0)
        if municipal and 3.05 <= span <= 6.1:
            content = {**base, "summary": f"Town-owned bridge with {span:g} m ({span * 3.281:.0f} ft) span may qualify for the MassDOT "
                                          f"Municipal Small Bridge Program (design up to $100k, construction up to $500k).",
                       "max_span_m": span}
            drafts.append(dict(draft_id=f"SBP-{key}", type="small_bridge_program", flag_ids=[], content=content,
                               approval_level="none", required_role="District Bridge Engineer", bridge_key=key))
    return drafts


def run(verbose=True):
    con = db.agent()
    acted = {r[0] for r in con.execute("SELECT draft_id FROM drafts WHERE status!='draft'")}
    con.execute("DELETE FROM drafts WHERE status='draft'")
    n = 0
    for d in build(con):
        if d["draft_id"] in acted:
            continue
        con.execute("INSERT INTO drafts (draft_id, bridge_key, flag_ids, type, content_json, approval_level, required_role, status, created_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?)",
                    (d["draft_id"], d["bridge_key"], json.dumps(d["flag_ids"]), d["type"], json.dumps(d["content"], default=str),
                     d["approval_level"], d["required_role"], "draft", db.now()))
        n += 1
    db.audit(con, "agent", "system", "create_drafts", "drafts", detail={"created": n, "kept_after_human_action": len(acted)})
    con.commit()
    if verbose:
        print("Drafts:", dict(con.execute("SELECT type, COUNT(*) FROM drafts GROUP BY 1").fetchall()))
    acceptance(con, verbose)
    return con


def acceptance(con, verbose=True):
    d = {r["type"]: r for r in con.execute("SELECT * FROM drafts WHERE bridge_key='A130010KB'")}
    assert {"work_order", "critical_deficiency_form", "scour_113_reeval_request", "si_a_correction"} <= set(d), f"A-13-001 drafts: {set(d)}"
    wo = [r for r in con.execute("SELECT * FROM drafts WHERE bridge_key='A130010KB' AND type='work_order'")
          if json.loads(r["content_json"])["finding"]["text"].find("Scour") >= 0]
    assert wo and json.loads(wo[0]["content_json"])["crew_options"][0]["crew"] == "D1-CONTRACTOR", "A-13-001 scour must go to D1-CONTRACTOR"
    assert all(d[t]["approval_level"] == "formal_signature" for t in ("critical_deficiency_form", "scour_113_reeval_request"))
    for r in con.execute("SELECT content_json FROM drafts WHERE type='work_order'"):
        for c in json.loads(r[0]).get("cost_candidates") or []:
            assert c["item_no"], "cost without a source bid item"
    if verbose:
        print("C acceptance checks passed")


if __name__ == "__main__":
    run(verbose="-q" not in sys.argv)
