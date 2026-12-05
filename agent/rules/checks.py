"""B: rule checks. Each rule is a small function registered in RULES; each flag cites its rule.

Reads findings/reports from agent.db and the source tables (read only). Never modifies findings.
Scanned reports are used only to measure OCR accuracy; rules run on the text reports so nothing is double-counted.
"""
from __future__ import annotations

import json
import math
import sys
from collections import Counter
from datetime import date, datetime

from agent.common import db
from agent.common.codes import RATING_ITEMS

RULES = []
FLOOD_RADIUS_KM = 30


def rule(fn):
    RULES.append(fn)
    return fn


# ---------- helpers ----------

def current_reports(con):
    return con.execute(
        f"SELECT * FROM reports WHERE is_prior=0 AND {db.CURRENT_SQL} AND insp_date IS NOT NULL ORDER BY bridge_key, insp_date").fetchall()


def nbi(con, key):
    return con.execute("SELECT * FROM src.derived_bridges WHERE substr(STRUCTURE_NUMBER_008,1,9)=?", (key,)).fetchone()


def deficiencies(con, report_id):
    return con.execute("SELECT * FROM findings WHERE report_id=? AND kind='deficiency'", (report_id,)).fetchall()


def ratings(con, report_id):
    return {r["item"]: r for r in con.execute("SELECT * FROM findings WHERE report_id=? AND kind='rating'", (report_id,))}


def label(rep):
    return f"{rep['bdept']} ({rep['town']}, {rep['insp_type'].lower()} inspection {rep['insp_date']})"


def flag(rule_id, cite, rep, message, severity, evidence, finding=None):
    if rep["extract_method"] == "grok_text":
        message += " [Real town report read by Grok: check the source page before acting.]"
        evidence = {**evidence, "unverified_extraction": True}
    return dict(rule_id=rule_id, rule_cite=cite, bridge_key=rep["bridge_key"], report_id=rep["report_id"],
                finding_id=finding["finding_id"] if finding else None, message=message, severity=severity,
                evidence_json=json.dumps(evidence, default=str))


def src_ref(f):
    return {"finding_id": f["finding_id"], "page": f["page"], "text": f["raw_text"]}


def latlon(b):
    """NBI items 16/17 are DDMMSSss strings."""
    try:
        la, lo = b["LAT_016"], b["LONG_017"].lstrip("0")
        lat = int(la[:2]) + int(la[2:4]) / 60 + int(la[4:]) / 360000
        lo = b["LONG_017"]
        lon = int(lo[:3]) + int(lo[3:5]) / 60 + int(lo[5:]) / 360000
        return lat, -lon
    except (TypeError, ValueError):
        return None


def km(a, b):
    (la1, lo1), (la2, lo2) = a, b
    p = math.pi / 180
    h = math.sin((la2 - la1) * p / 2) ** 2 + math.cos(la1 * p) * math.cos(la2 * p) * math.sin((lo2 - lo1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def floods_near(con, b, since: str | None):
    pos = latlon(b)
    if not pos:
        return []
    out = []
    for e in con.execute(
            "SELECT EVENT_ID, EVENT_TYPE, BEGIN_DATE_TIME, CZ_NAME, BEGIN_LAT, BEGIN_LON, BEGIN_LOCATION, EVENT_NARRATIVE "
            "FROM src.public_storm_events WHERE EVENT_TYPE IN ('Flood','Flash Flood') AND BEGIN_LAT != ''"):
        d = datetime.strptime(e["BEGIN_DATE_TIME"], "%d-%b-%y %H:%M:%S").date()
        if since and d.isoformat() < since:
            continue
        dist = km(pos, (float(e["BEGIN_LAT"]), float(e["BEGIN_LON"])))
        if dist <= FLOOD_RADIUS_KM:
            out.append({"event_id": e["EVENT_ID"], "type": e["EVENT_TYPE"], "date": d.isoformat(),
                        "km": round(dist, 1), "place": (e["BEGIN_LOCATION"] or e["CZ_NAME"]).title(),
                        "narrative": (e["EVENT_NARRATIVE"] or "")[:160]})
    return sorted(out, key=lambda x: x["date"])


# ---------- rules ----------

@rule
def r1_urgency_code(con):
    """BIH 4.6.4: every Critical deficiency must be urgency I, and only Critical deficiencies may be I."""
    for rep in current_reports(con):
        for f in deficiencies(con, rep["report_id"]):
            crit = f["severity_raw"] == "Critical"
            if crit and f["urgency_code"] != "I":
                msg = (f"{label(rep)}: {f['element']} finding is Critical but coded '{f['urgency_raw']}'. "
                       f"Critical deficiencies require Immediate action and a call to the DBIE.")
            elif not crit and f["urgency_code"] == "I":
                msg = (f"{label(rep)}: {f['element']} finding is coded Immediate but severity is '{f['severity_raw']}'. "
                       f"Immediate is reserved for Critical deficiencies; confirm the severity.")
            else:
                continue
            yield flag("R1", "MassDOT BIH 4.6.4", rep, msg, "critical",
                       {"source": src_ref(f), "severity": f["severity_raw"], "urgency": f["urgency_raw"]}, f)


@rule
def r2_rating_mismatch(con):
    """BIH 4.10.3 (6-7): report ratings must agree with the inventory (SI&A), or the change must be entered."""
    for rep in current_reports(con):
        b = nbi(con, rep["bridge_key"])
        for item, f in ratings(con, rep["report_id"]).items():
            name, col = RATING_ITEMS[item]
            rv, nv = f["rating"], b[col]
            if rv is None or nv is None or rv == nv:
                continue
            sev = "critical" if db.rating_int(rv) is not None and db.rating_int(rv) <= 3 else "high"
            msg = (f"{label(rep)}: report rates {name.lower()} (item {item}) {rv}, inventory still says {nv}. "
                   f"Update the SI&A or document why.")
            yield flag("R2", "MassDOT BIH 4.10.3 (6-7)", rep, msg, sev,
                       {"source": src_ref(f), "item": item, "report": rv, "inventory": nv, "inventory_column": col}, f)


@rule
def r3_rating_drop(con):
    """BIH 4.5.10: a drop to 4, or from 4 to 3, on items 58/59/60/62 must be reported to the DBIE."""
    for rep in current_reports(con):
        prior = con.execute(
            f"SELECT report_id, insp_date FROM reports WHERE bridge_key=? AND insp_date<? AND {db.CURRENT_SQL} "
            "ORDER BY insp_date DESC LIMIT 1", (rep["bridge_key"], rep["insp_date"])).fetchone()
        base_label = f"previous report {prior['insp_date']}" if prior else "inventory"
        before = {k: v["rating"] for k, v in ratings(con, prior["report_id"]).items()} if prior else \
            {k: nbi(con, rep["bridge_key"])[col] for k, (_, col) in RATING_ITEMS.items()}
        for item, f in ratings(con, rep["report_id"]).items():
            if item == "61":
                continue
            new, old = db.rating_int(f["rating"]), db.rating_int(before.get(item))
            if new is None or old is None:
                continue
            if (new == 4 and old > 4) or (new <= 3 and old >= 4):
                name = RATING_ITEMS[item][0].lower()
                msg = f"{label(rep)}: {name} dropped from {old} ({base_label}) to {new}. DBIE notification required."
                yield flag("R3", "MassDOT BIH 4.5.10", rep, msg, "high",
                           {"source": src_ref(f), "item": item, "before": old, "after": new, "compared_with": base_label}, f)


SCOUR_WORDS = ("scour", "undermin", "riprap", "erosion")


@rule
def r4_scour_reevaluation(con):
    """BIH 4.5.9: scour/undermining evidence means Item 113 must be re-evaluated, even when coded above 3."""
    for rep in current_reports(con):
        b = nbi(con, rep["bridge_key"])
        code = b["SCOUR_CRITICAL_113"]
        if not (code and code.isdigit() and int(code) > 3):
            continue
        for f in deficiencies(con, rep["report_id"]):
            text = f"{f['element']} {f['description']}".lower()
            if not any(w in text for w in SCOUR_WORDS):
                continue
            crit = f["severity_raw"] == "Critical"
            if not crit and f["severity_raw"] not in ("Severe", "Moderate"):
                continue
            msg = (f"{label(rep)}: {f['severity_raw'].lower()} scour evidence ('{f['description'][:90]}'), "
                   f"but Item 113 is still coded {code} (not scour critical). File an Item 113 re-evaluation request.")
            yield flag("R4", "MassDOT BIH 4.5.9", rep, msg, "critical" if crit else "high",
                       {"source": src_ref(f), "scour_113": code}, f)


# Work types that can address each kind of finding. Routine sweeping never covers a Critical finding.
COVERS = {
    "DECK": ("Patch potholes", "Seal deck cracks", "Reseal deck joint"),
    "SUPER": ("Spot-paint corroded steel", "Clean and lubricate bearings"),
    "SUB": ("Clear vegetation from abutments",),
    "CHANNEL": ("Remove debris at piers",),
    "CULVERT": ("Remove debris at piers",),
}


@rule
def r5_no_work_order(con):
    """BIH 4.7.3: Critical deficiencies need documented corrective action within one month; Severe/ASAP need action on receipt."""
    for rep in current_reports(con):
        orders = con.execute(
            "SELECT WORK_ORDER_ID, WORK_TYPE, CATEGORY, STATUS, DATE_OPENED, CREW FROM src.simulated_work_orders "
            "WHERE substr(STRUCTURE_NUMBER_008,1,9)=? AND STATUS!='Closed' AND DATE_OPENED>=?",
            (rep["bridge_key"], rep["insp_date"])).fetchall()
        for f in deficiencies(con, rep["report_id"]):
            crit = f["severity_raw"] == "Critical"
            if not (crit or (f["severity_raw"] == "Severe" and f["urgency_code"] == "A")):
                continue
            ok = COVERS.get(f["item"], ())
            if f["element"] == "Railing":
                ok = ok + ("Repair guardrail",)
            covering = [o for o in orders if o["CATEGORY"] == "Emergency"
                        or (not crit or o["CATEGORY"] != "Routine") and any(o["WORK_TYPE"].startswith(w) for w in ok)]
            if covering:
                continue
            days = (db.TODAY - date.fromisoformat(rep["insp_date"])).days
            overdue = crit and days > 30
            what = "Critical" if crit else "Severe/ASAP"
            msg = (f"{label(rep)}: {what} {f['element'] or f['item']} finding has no open work order that addresses it "
                   f"({days} days since the report"
                   + (", past the 1-month critical follow-up" if overdue else "") + "). "
                   + (f"Open orders on this bridge: {', '.join(o['WORK_TYPE'] for o in orders)}." if orders else "No open orders on this bridge."))
            yield flag("R5", "MassDOT BIH 4.7.3", rep, msg, "critical" if crit else "high",
                       {"source": src_ref(f), "days_since_report": days, "overdue": overdue,
                        "open_orders_checked": [dict(o) for o in orders]}, f)


@rule
def r6_flood_since_inspection(con):
    """FHWA Coding Guide Item 113 / BIH 4.5.9: bridges over water with scour code 3-5 need a check after a nearby flood."""
    for rep in current_reports(con):
        b = nbi(con, rep["bridge_key"])
        code = b["SCOUR_CRITICAL_113"]
        if not (code and code.isdigit() and int(code) <= 5):
            continue
        floods = floods_near(con, b, since=rep["insp_date"])
        if not floods:
            continue
        last = floods[-1]
        msg = (f"{label(rep)}: scour code {code} and {len(floods)} NOAA flood report(s) within {FLOOD_RADIUS_KM} km since "
               f"this inspection, latest {last['date']} near {last['place']} ({last['km']} km). Consider a post-flood inspection.")
        yield flag("R6", "FHWA Coding Guide Item 113; MassDOT BIH 4.5.9", rep, msg, "medium",
                   {"scour_113": code, "floods": floods[-5:]})


def run(verbose=True):
    con = db.agent()
    con.execute("DELETE FROM flags WHERE rule_id LIKE 'R%'")
    counts = Counter()
    for fn in RULES:
        for n, fl in enumerate(fn(con), 1):
            fl["flag_id"] = f"{fl['rule_id']}-{fl['report_id']}-{fl['finding_id'] or 'report'}"
            fl["created_at"] = db.now()
            cols = ",".join(fl)
            con.execute(f"INSERT OR REPLACE INTO flags ({cols}) VALUES ({','.join('?' * len(fl))})", list(fl.values()))
            counts[fl["rule_id"]] += 1
    db.audit(con, "agent", "system", "run_rules", "flags", detail=dict(counts))
    con.commit()
    if verbose:
        print("Flags per rule:", dict(sorted(counts.items())))
    acceptance(con, verbose)
    return con


def acceptance(con, verbose=True):
    q = lambda s, *a: con.execute(s, a).fetchall()
    r1 = q("SELECT f.severity_raw, f.urgency_raw FROM flags g JOIN findings f USING(finding_id) JOIN reports r "
           "ON r.report_id=f.report_id WHERE rule_id='R1' AND r.extract_method='regex'")
    assert sorted(map(tuple, r1)) == [("Critical", "ASAP"), ("Critical", "ASAP"), ("Minor", "Immediate")], f"R1: {r1}"
    r2 = {(r["report_id"].split("_")[0], json.loads(r["evidence_json"])["item"]) for r in q("SELECT * FROM flags WHERE rule_id='R2'")}
    want = {("A-13-001", "60"), ("A-13-001", "61"), ("B-16-117", "60"), ("W-09-009", "62")}
    assert want <= r2, f"R2 missing {want - r2}"
    if verbose and r2 - want:
        print("  R2 extra hits for human review:", sorted(r2 - want))
    assert q("SELECT 1 FROM flags WHERE rule_id='R4' AND report_id LIKE 'A-13-001%'"), "R4 must flag A-13-001"
    assert q("SELECT 1 FROM flags WHERE rule_id='R5' AND report_id LIKE 'A-13-001%' AND severity='critical'"), "R5 must flag A-13-001"
    if verbose:
        print("B acceptance checks passed")
        for r in q("SELECT rule_id, message FROM flags WHERE severity='critical' ORDER BY rule_id LIMIT 12"):
            print(f"  [{r[0]}] {r[1][:150]}")


if __name__ == "__main__":
    run(verbose="-q" not in sys.argv)
