"""Crew layer: job hours from history, crew backlog, what a critical job bumps, and recording assignments.

Kept deliberately thin. Crew scheduling is the maintenance supervisor's job; this only shows the trade-off
so the engineer can decide. All numbers come from simulated_crews_calendar and simulated_work_orders.
"""
from __future__ import annotations

import math
from datetime import date, timedelta
from functools import lru_cache

from agent.common import db

# Finding element -> the closest historical work type (for typical hours). Critical work uses emergency shoring.
ELEMENT_TO_WORK_TYPE = {
    "Wearing surface": "Patch potholes on bridge deck",
    "Deck": "Seal deck cracks",
    "Joints": "Reseal deck joint",
    "Railing": "Repair guardrail / bridge railing after collision",
    "Signs": "Install / replace signs (clearance, posting, object markers)",
    "Load rating": "Install / replace signs (clearance, posting, object markers)",
    "Bearings": "Clean and lubricate bearings",
    "Beams/girders": "Spot-paint corroded steel",
    "Diaphragms": "Spot-paint corroded steel",
    "Channel": "Remove debris at piers / upstream face",
    "Scour": "Remove debris at piers / upstream face",
    "Abutments": "Clear vegetation from abutments and wingwalls",
    "Wingwalls": "Clear vegetation from abutments and wingwalls",
}
EMERGENCY = "Emergency shoring / temporary repair"
OPEN_STATUSES = ("Open", "Scheduled")


@lru_cache(maxsize=None)
def _type_hours():
    con = db.source()
    return {r[0]: (r[1], r[2], r[3]) for r in con.execute(
        "SELECT WORK_TYPE, AVG(ACTUAL_HOURS), AVG(EST_HOURS), COUNT(*) FROM simulated_work_orders "
        "WHERE STATUS='Closed' AND ACTUAL_HOURS!='' GROUP BY 1")}


def job_hours(element: str | None, critical: bool):
    """Typical hours for one job, from closed work orders of the closest type."""
    wt = EMERGENCY if critical else ELEMENT_TO_WORK_TYPE.get(element or "")
    if not wt or wt not in _type_hours():
        return None
    actual, est, n = _type_hours()[wt]
    return {"work_type": wt, "hours": round(actual, 1), "basis": f"average actual hours of {n} closed '{wt}' orders"}


def backlog(con, crew: str):
    """Queued work for a crew: Open + Scheduled orders (winter-deferred listed separately)."""
    cal = con.execute("SELECT * FROM src.simulated_crews_calendar WHERE CREW=?", (crew,)).fetchone()
    rows = con.execute(
        "SELECT WORK_ORDER_ID, BDEPT, WORK_TYPE, CATEGORY, STATUS, DATE_OPENED, EST_HOURS FROM src.simulated_work_orders "
        "WHERE CREW=? AND STATUS!='Closed' ORDER BY DATE_OPENED", (crew,)).fetchall()
    queued = [dict(r) for r in rows if r["STATUS"] in OPEN_STATUSES]
    deferred = [dict(r) for r in rows if r["STATUS"] == "Deferred - winter"]
    new = [dict(r) for r in con.execute("SELECT * FROM assignments WHERE crew=? AND status='assigned'", (crew,))]
    hours = sum(float(r["EST_HOURS"] or 0) for r in queued) + sum(a["est_hours"] or 0 for a in new)
    per_week = float(cal["HOURS_PER_WEEK_AVAILABLE"]) if cal else None
    return {
        "crew": crew, "in_calendar": cal is not None,
        "hours_per_week": per_week, "booked_through": cal["BOOKED_THROUGH"] if cal else None,
        "queued_orders": len(queued), "queued_hours": round(hours, 1),
        "weeks_of_work": round(hours / per_week, 1) if per_week else None,
        "winter_deferred_orders": len(deferred),
        "winter_deferred_hours": round(sum(float(r["EST_HOURS"] or 0) for r in deferred), 1),
        "new_assignments": len(new), "queue": queued,
    }


def bump_impact(con, crew: str, hours: float):
    """If a critical job of `hours` goes to the front of this crew's queue, what slips and by how much."""
    b = backlog(con, crew)
    if not b["hours_per_week"] or not hours:
        return None
    days = math.ceil(hours / (b["hours_per_week"] / 5))
    routine = [q for q in b["queue"] if q["CATEGORY"] in ("Routine", "Preventive")]
    yield_hours, can_yield = 0.0, []
    for q in routine:  # oldest routine jobs first: the least risky to push back
        if yield_hours >= hours:
            break
        can_yield.append(f"{q['WORK_ORDER_ID']} {q['WORK_TYPE']} ({q['BDEPT']}, {q['EST_HOURS']} h)")
        yield_hours += float(q["EST_HOURS"] or 0)
    return {
        "crew": crew, "job_hours": hours, "crew_days": days,
        "queued_jobs_delayed": b["queued_orders"],
        "summary": f"Takes about {days} working day(s) of {crew}; its {b['queued_orders']} queued jobs "
                   f"({b['queued_hours']} h) slip by about {days} day(s).",
        "suggest_deferring": can_yield,
    }


def plan_dates(start: str, hours: float | None, per_week: float | None):
    s = date.fromisoformat(start)
    if not hours or not per_week:
        return s.isoformat(), None
    days = max(1, math.ceil(hours / (per_week / 5)))
    d, left = s, days - 1
    while left > 0:
        d += timedelta(days=1)
        if d.weekday() < 5:
            left -= 1
    return s.isoformat(), d.isoformat()


def assign(con, draft_id: str, content: dict, crew: str, actor: str, role: str):
    """Record the engineer's crew choice as a new work order. Called only from an approval or signature."""
    opt = next((o for o in content.get("crew_options", []) if o.get("crew") == crew), None)
    if not opt:
        raise ValueError(f"{crew} is not one of the draft's crew options")
    hrs = (content.get("job_hours") or {}).get("hours")
    start, end = plan_dates(opt["earliest_start"], hrs, opt.get("hours_per_week") and float(opt["hours_per_week"]))
    aid = f"WO-NEW-{content['bdept']}-{db.sha256(draft_id)[:6].upper()}"
    con.execute(
        "INSERT OR REPLACE INTO assignments (assignment_id, draft_id, bridge_key, crew, work_type, description, est_hours, "
        "planned_start, planned_end, priority, status, created_by, created_role, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (aid, draft_id, content["bridge"], crew, (content.get("job_hours") or {}).get("work_type"),
         content["summary"], hrs, start, end, "Emergency" if content.get("severity") == "Critical" else "Repair",
         "assigned", actor, role, db.now()))
    db.audit(con, actor, role, "assigned_crew", aid, content={"draft_id": draft_id, "crew": crew, "start": start, "end": end},
             detail={"draft_id": draft_id})
    return aid, start, end
