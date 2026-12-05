"""Build a SimOps-shaped board for one planning week from the grokathon bridges data.

SimOps concept      -> bridges data
  zone              -> a bridge (BR. DEPT. NO.); one crew on a bridge at a time (lane closure)
  trade / seat      -> a maintenance crew (SIMULATED_crews_calendar.csv)
  task              -> an open / scheduled / winter-deferred work order (SIMULATED_work_orders.csv)
  duration          -> ceil(EST_HOURS / (crew size x 8 h)) days
  allowed           -> crews whose CAN_DO covers the work; contractor-only work goes to *-CONTRACTOR
  crew_limit        -> HOURS_PER_WEEK_AVAILABLE
  private brief     -> each crew's own calendar row (bookings, winter restriction)
  priority          -> category + bridge condition + posting + traffic (DERIVED_bridges.csv)
  new rule          -> winter_restriction: no deck concrete / joint work Dec 1 - Mar 31 for in-house crews

  traffic (optional) -> --traffic traffic.json (traffic.py): holiday moratorium days, per-bridge detour and delay,
                        district delay budgets and the sign-off threshold for the Highway Operations Center seat

Usage:  python build_board.py <grokathon data/bridges dir> [--week-start 2026-12-07] [--out board.json]
                              [--deficiencies deficiencies.json] [--traffic traffic.json]
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import pandas as pd

WINTER_BLOCKED = {"Patch potholes on bridge deck", "Reseal deck joint", "Seal deck cracks"}
CONTRACTOR_ONLY = {"Emergency shoring / temporary repair", "Spot-paint corroded steel"}
CATEGORY_W = {"Emergency": 100, "Repair": 40, "Preventive": 20, "Routine": 10}
COND_W = {"P": 30, "F": 10, "G": 0}


URGENCY_W = {"Immediate": 100, "ASAP": 60, "Prioritize": 30, "Schedule": 10}
URGENCY_CAT = {"Immediate": "Emergency", "ASAP": "Repair", "Prioritize": "Repair", "Schedule": "Preventive"}
SEVERITY_W = {"Critical": 30, "Severe": 20, "Moderate": 10, "Minor": 0}
SEV_RANK = {"Minor": 0, "Moderate": 1, "Severe": 2, "Critical": 3}
IN_HOUSE_DECK = {"Railing", "Signs", "Wearing surface", "Joints", "Deck", "Load rating"}
WINTER_DECK = {"Wearing surface", "Joints", "Deck"}  # deck concrete and joint work
THIS_WEEK = {"Immediate", "ASAP"}  # Prioritize = next maintenance cycle, Schedule = routine: not this week's board
PER_HOUR = {"SF": 25, "LF": 20}  # planning assumption: quantity a crew clears per hour; EA = 2 h each


def finding_hours(qty: int, unit: str) -> int:
    h = qty * 2 if unit == "EA" else qty / PER_HOUR.get(unit, 20)
    return int(min(40, max(4, math.ceil(h))))


def inspection_tasks(data, bridges, crew_rows, start, winter):
    """Turn inspection deficiencies into tasks. Per bridge: the latest routine report, plus any special report
    newer than it. Each finding is compared with the prior cycle (new / worse) and keeps its PDF source."""
    rows = data["deficiencies"]
    key9 = {sn[:9]: sn for sn in bridges.index}
    current = [r for r in rows if r["cycle"] == "current"]
    latest = {}
    for r in current:
        if r["report_type"] == "routine":
            latest[r["bdept"]] = max(latest.get(r["bdept"], ""), r["report_date"])
    keep = [r for r in current if r["report_date"] == latest.get(r["bdept"])
            or (r["report_type"] == "special" and r["report_date"] >= latest.get(r["bdept"], ""))]
    prior = {}
    for r in rows:
        if r["cycle"] == "prior":
            k = (r["bdept"], r["group"], r["element"])
            prior[k] = max(prior.get(k, -1), SEV_RANK[r["severity"]])
    has_prior = {r["bdept"] for r in rows if r["cycle"] == "prior"}
    tasks, flags, deferred, old = [], [], [], set()
    for r in keep:
        sn = key9.get(r["bdept"].replace("-", "") + r["bin"])
        if sn is None:
            flags.append({"finding": r["bdept"], "flag": "bridge not in master table"})
            continue
        b = bridges.loc[sn]
        district = "D6" if b.CLUSTER == "Greater Boston" else "D1"
        contractor = f"{district}-CONTRACTOR"
        in_house = [c for c in crew_rows if c.startswith(district) and c != contractor]
        deck = r["group"] == "DECK" and r["element"] in IN_HOUSE_DECK
        blocked = winter and deck and r["element"] in WINTER_DECK
        allowed = in_house + [contractor] if deck and not blocked else [contractor]
        posted = b.OPEN_CLOSED_POSTED_041 != "A"
        k = (r["bdept"], r["group"], r["element"])
        trend = ("new since prior report" if k not in prior else
                 "worse than prior report" if SEV_RANK[r["severity"]] > prior[k] else "unchanged or better") \
            if r["bdept"] in has_prior else "no prior report on file"
        age = (start - pd.Timestamp(r["report_date"])).days
        tid = f"INS-{r['bdept']}-{r['report_date']}-{r['item']}"
        mismatch = (r["urgency"] == "Immediate" and r["severity"] == "Minor") or \
                   (r["severity"] == "Critical" and r["urgency"] in ("Prioritize", "Schedule"))
        if mismatch:
            flags.append({"finding": tid, "flag": f"urgency {r['urgency']} does not fit severity {r['severity']}",
                          "source": r["source"]})
        if age > 730 and r["source"]["file"] not in old:
            old.add(r["source"]["file"])
            flags.append({"finding": r["bdept"], "flag": f"latest report is {age // 365} years old; confirm its "
                                                         f"findings still stand before mobilizing",
                          "source": r["source"]})
        if r["urgency"] not in THIS_WEEK:
            deferred.append({"finding": tid, "bridge": r["bdept"], "urgency": r["urgency"],
                             "severity": r["severity"], "what": f"{r['group']} / {r['element']}: "
                             f"{r['description'][:70]}", "qty": f"{r['qty']} {r['unit']}", "source": r["source"]})
            continue
        priority = (URGENCY_W[r["urgency"]] + SEVERITY_W[r["severity"]] + COND_W[b.BRIDGE_CONDITION]
                    + (20 if posted else 0) + min(int(b.ADT_029) // 10000, 10)
                    + (10 if trend.startswith(("new", "worse")) else 0))
        tasks.append({
            "id": tid,
            "trade": allowed[0],
            "label": f"{r['element']}: {r['description'][:70]} - {b.TOWN} {r['bdept']}",
            "status": "unscheduled", "zone": None, "days": None,
            "duration": 1, "est_hours": finding_hours(r["qty"], r["unit"]),
            "allowed_zones": [r["bdept"]],
            "allowed_trades": allowed,
            "category": URGENCY_CAT[r["urgency"]],
            "priority": priority,
            "why": {"category": URGENCY_CAT[r["urgency"]], "bridge_condition": b.BRIDGE_CONDITION,
                    "posted_or_closed": bool(posted), "adt": int(b.ADT_029), "days_open": age,
                    "work_type": f"{r['group']} / {r['element']}", "winter_blocked": bool(blocked),
                    "source": "inspection", "urgency": r["urgency"], "severity": r["severity"],
                    "qty": f"{r['qty']} {r['unit']}", "trend": trend, "report": r["source"]["file"],
                    "page": r["source"]["page"], "method": r["source"]["method"], "review_flag": bool(mismatch)},
            "predecessors": [],
        })
    return tasks, flags, deferred


def traffic_section(tr, board, tasks, budget_closures):
    import statistics

    from traffic import calendar, closure_delay
    days = calendar(board["week_start"])
    keep = ("lat", "lon", "adt", "lanes", "truck_pct", "district", "carries", "over", "extra_km", "extra_src",
            "nbi_detour_km", "delay_vh", "work_window", "on_detour", "diverted_share")
    bridges = {}
    for z in board["zones"]:
        b = tr["bridges"].get(z)
        if b is None:
            continue
        r = b.get("route", {})
        b = {**b}
        b["delay_vh"], b["work_window"], b["diverted_share"] = closure_delay(b["adt"], b["lanes"], b["extra_km"])
        bridges[z] = {**{k: b[k] for k in keep},
                      "route": {k: r[k] for k in ("direct_km", "direct_min", "detour_km", "detour_min", "extra_min",
                                                  "direct_path", "detour_path") if k in r}}
    budget = {}
    for dist in ("D6", "D1"):
        vals = [b["delay_vh"] for b in bridges.values() if b["district"] == dist]
        if vals:  # k typical closures a day, and never less than the single biggest closure
            budget[dist] = int(round(max(budget_closures * statistics.median(vals), max(vals) * 1.1), -1))
    vals = sorted(b["delay_vh"] for b in bridges.values())
    signoff = vals[int(0.9 * (len(vals) - 1))] if vals else 10 ** 9
    for t in tasks:
        b = bridges.get(t["allowed_zones"][0])
        if b:
            t["why"]["traffic"] = {
                "delay_vh_day": b["delay_vh"], "extra_km": b["extra_km"], "detour_from": b["extra_src"],
                "extra_min": b["route"].get("extra_min"), "work_window": b["work_window"],
                "by_day": [None if d["moratorium"] and t["category"] != "Emergency"
                           else round(b["delay_vh"] * d["factor"]) for d in days]}
    return {"days": days, "bridges": bridges, "budget_vh_per_day": budget, "signoff_vh": signoff,
            "speed_kmh": 40, "source": "NBI 2025 ADT/lanes/detour; OSRM (OpenStreetMap) routes; US+MA holidays"}


def in_winter(day: pd.Timestamp) -> bool:
    return day.month in (12, 1, 2, 3)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("data")
    ap.add_argument("--week-start", default="2026-12-07")
    ap.add_argument("--out", default="board.json")
    ap.add_argument("--deficiencies", help="deficiencies.json from extract_reports.py: adds inspection findings as tasks")
    ap.add_argument("--traffic", help="traffic.json from traffic.py: adds holidays, detours and traffic rules")
    ap.add_argument("--budget-closures", type=float, default=6.0,
                    help="district daily delay budget = this many typical (median) closures' delay")
    a = ap.parse_args()
    d = Path(a.data)

    bridges = pd.read_csv(d / "DERIVED_bridges.csv", low_memory=False).set_index("STRUCTURE_NUMBER_008")
    crews = pd.read_csv(d / "SIMULATED_crews_calendar.csv")
    wo = pd.read_csv(d / "SIMULATED_work_orders.csv", parse_dates=["DATE_OPENED"])
    wo = wo[wo.STATUS != "Closed"].copy()

    start = pd.Timestamp(a.week_start)
    days = [start + pd.Timedelta(days=i) for i in range(5)]
    winter = in_winter(start)

    crew_rows = {r.CREW: r for r in crews.itertuples()}
    tasks, unknown_crews = [], set()
    for r in wo.itertuples():
        b = bridges.loc[r.STRUCTURE_NUMBER_008]
        district = "D6" if b.CLUSTER == "Greater Boston" else "D1"  # crews cover the clusters, not NBI districts
        contractor = f"{district}-CONTRACTOR"
        in_house = [c for c in crew_rows if c.startswith(district) and c != contractor]
        allowed = [contractor] if r.WORK_TYPE in CONTRACTOR_ONLY else in_house + [contractor]
        if winter and r.WORK_TYPE in WINTER_BLOCKED:
            allowed = [contractor]  # contractor may place concrete with cold-weather protection
        if r.CREW not in crew_rows:
            unknown_crews.add(r.CREW)
        size = crew_rows[allowed[0]].CREW_SIZE
        posted = b.OPEN_CLOSED_POSTED_041 != "A"
        priority = (CATEGORY_W[r.CATEGORY] + COND_W[b.BRIDGE_CONDITION] + (20 if posted else 0)
                    + min(int(b.ADT_029) // 10000, 10) + min((start - r.DATE_OPENED).days // 30, 12))
        tasks.append({
            "id": r.WORK_ORDER_ID,
            "trade": r.CREW if r.CREW in allowed else allowed[0],
            "label": f"{r.WORK_TYPE} - {b.TOWN} {r.BDEPT}",
            "status": "unscheduled" if r.STATUS != "Scheduled" else "proposed",
            "zone": None,
            "days": None,
            "duration": max(1, math.ceil(r.EST_HOURS / (size * 8))),
            "est_hours": int(r.EST_HOURS),
            "allowed_zones": [r.BDEPT],
            "allowed_trades": allowed,
            "category": r.CATEGORY,
            "priority": priority,
            "why": {"category": r.CATEGORY, "bridge_condition": b.BRIDGE_CONDITION,
                    "posted_or_closed": bool(posted), "adt": int(b.ADT_029),
                    "days_open": int((start - r.DATE_OPENED).days), "wo_status": r.STATUS,
                    "work_type": r.WORK_TYPE, "winter_blocked": bool(winter and r.WORK_TYPE in WINTER_BLOCKED),
                    "source": "work_order"},
            "predecessors": [],
        })

    flags, deferred = [], []
    if a.deficiencies:
        found, flags, deferred = inspection_tasks(json.loads(Path(a.deficiencies).read_text()), bridges, crew_rows, start, winter)
        tasks += found

    # emergency work on a bridge (shoring, Immediate findings) comes before any other work on that bridge
    emergency = {}
    for t in tasks:
        if t["category"] == "Emergency":
            emergency.setdefault(t["allowed_zones"][0], []).append(t["id"])
    for t in tasks:
        if t["category"] != "Emergency":
            t["predecessors"] += emergency.get(t["allowed_zones"][0], [])

    tasks.sort(key=lambda t: -t["priority"])
    briefs = {c: {"crew_size": int(r.CREW_SIZE), "hours_per_week": int(r.HOURS_PER_WEEK_AVAILABLE),
                  "can_do": r.CAN_DO, "cannot_do": None if pd.isna(r.CANNOT_DO) else r.CANNOT_DO,
                  "winter_restriction": r.WINTER_RESTRICTION, "booked_through": r.BOOKED_THROUGH}
              for c, r in crew_rows.items()}
    board = {
        "source": "grokathon data/bridges (work orders and crews are SIMULATED; bridges are real NBI 2025)",
        "week_start": str(start.date()),
        "days": [str(x.date()) for x in days],
        "winter": winter,
        "zones": sorted({t["allowed_zones"][0] for t in tasks}),
        "trades": sorted(crew_rows),
        "rules": ["zone_exclusive", "crew_limit", "precedence", "skill_match", "winter_restriction"],
        "tasks": tasks,
        "briefs_private": briefs,
        "data_gaps": {"work_order_crews_missing_from_calendar": sorted(unknown_crews)},
        "review_flags": flags,
        "deferred_findings": deferred,
    }
    if a.traffic:
        board["traffic"] = traffic_section(json.loads(Path(a.traffic).read_text()), board, tasks, a.budget_closures)
    Path(a.out).write_text(json.dumps(board, indent=1))

    hours = pd.DataFrame(tasks).groupby("trade").est_hours.sum()
    print(f"{len(tasks)} tasks on {len(board['zones'])} bridges for {len(crew_rows)} crews, week of {start.date()}"
          f" (winter={winter})")
    for c, r in crew_rows.items():
        print(f"  {c:14s} demand {hours.get(c, 0):4d} h  vs capacity {r.HOURS_PER_WEEK_AVAILABLE} h/wk")
    print("top 5 by priority:")
    for t in tasks[:5]:
        print(f"  {t['priority']:3d}  {t['id']}  {t['label']}  -> {t['trade']}")
    if a.deficiencies:
        ins = [t for t in tasks if t["why"].get("source") == "inspection"]
        print(f"inspection findings: {len(ins)} on this week's board (Immediate/ASAP), "
              f"{len(deferred)} deferred to the next cycle (Prioritize/Schedule)")
    if flags:
        print(f"{len(flags)} flags for engineer review, e.g.:", flags[0]["flag"])
    if a.traffic:
        tr = board["traffic"]
        print("traffic days:", [(x["weekday"], x["holiday"] or x["travel_day_before"] and "travel day" or "",
                                 x["factor"]) for x in tr["days"]])
        print(f"traffic budget (vehicle-hours/day): {tr['budget_vh_per_day']}; Highway Ops signs closures over "
              f"{tr['signoff_vh']:,} vh/day")
    if unknown_crews:
        print("data gap: work orders name crews missing from the calendar:", sorted(unknown_crews))
    print("wrote", a.out)


if __name__ == "__main__":
    main()
