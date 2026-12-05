"""E: one decision per bridge. What we do, when, with whom, how traffic is handled, and what it costs the public.

Inputs are everything earlier stages produced: work-order drafts (findings, severity, cost, job hours), the bridge
inventory (traffic, trucks, lanes, detour, route class, what runs underneath), the crew calendar, the season,
holiday windows and NOAA storm history.

How the choice is made (deterministic, every reason traceable):
  1. Hard rules: critical work starts now (BIH 4.7.3); in-house deck/joint/concrete work waits for Apr 1;
     structural steel, bearings and scour need a contract crew; non-critical in-stream work waits for low flow.
  2. Traffic options are generated per phase and the feasible one with the least public delay is chosen
     (vehicle-hours), with penalties for detours that may push trucks over posted bridges.
  3. Crews are assigned across all bridges together, most urgent first, so crews work in parallel and no
     critical job waits behind routine work.
Run: python -m agent.decide.engine
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from datetime import date, timedelta

from agent.actions import crews as crewlib
from agent.common import db
from agent.common.codes import bridge_name
from agent.decide import calendar as cal
from agent.rules.checks import km, latlon

# element -> (work description, needs the roadway, winter-sensitive, contract crew required, in-stream)
WORK = {
    "Deck": ("concrete deck patching", True, True, False, False),
    "Wearing surface": ("asphalt patching", True, True, False, False),
    "Joints": ("deck joint repair", True, True, False, False),
    "Railing": ("railing repair", True, False, False, False),
    "Signs": ("sign work", False, False, False, False),
    "Load rating": ("load posting signs", False, False, False, False),
    "Beams/girders": ("structural steel repair", False, False, True, False),
    "Diaphragms": ("structural steel repair", False, False, True, False),
    "Bearings": ("bearing jacking and repair", False, False, True, False),
    "Abutments": ("substructure concrete repair", False, True, False, False),
    "Piers": ("substructure concrete repair", False, True, False, False),
    "Wingwalls": ("substructure concrete repair", False, True, False, False),
    "Scour": ("scour countermeasure (riprap)", False, False, True, True),
    "Channel": ("channel and scour work", False, False, True, True),
    "Culvert barrel": ("culvert invert repair", False, True, False, False),
}
FUNC = {"01": "rural interstate", "02": "rural principal arterial", "06": "rural minor arterial", "07": "rural major collector",
        "08": "rural minor collector", "09": "rural local road", "11": "urban interstate", "12": "urban freeway",
        "14": "urban principal arterial", "16": "urban minor arterial", "17": "urban collector", "19": "urban local road"}
UNDER = {"1": "highway", "2": "railroad", "3": "pedestrian/bike path", "4": "highway and railroad", "5": "waterway",
         "6": "highway and waterway", "7": "railroad and waterway", "8": "highway, waterway and railroad",
         "9": "relief waterway", "0": "other"}
DETOUR_KMH = 40          # average speed on a signed detour
NIGHT_SHARE = 0.12       # share of daily traffic between 9 pm and 5 am
NIGHT_PRODUCTIVITY = 0.7  # night shifts get less done per hour
LOW_FLOW_START = date(2027, 7, 1)


def _num(v, d=0.0):
    try:
        return float(v)
    except (TypeError, ValueError):
        return d


def _workdays(start: date, n: int) -> date:
    d, left = start, max(1, n) - 1
    while not cal.workday(d):
        d += timedelta(days=1)
    while left > 0:
        d += timedelta(days=1)
        if cal.workday(d):
            left -= 1
    return d


def _monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


# ---------------- facts ----------------
def facts(con, b):
    lanes = int(_num(b["TRAFFIC_LANES_ON_028A"], 2)) or 1
    direction = (b["TRAFFIC_DIRECTION_102"] or "2").strip()
    func = (b["FUNCTIONAL_CLASS_026"] or "").strip()
    adt = int(_num(b["ADT_029"]))
    trucks = _num(b["PERCENT_ADT_TRUCK_109"])
    nhs = b["NATIONAL_NETWORK_110"] == "1" or b["STRAHNET_HIGHWAY_100"] not in ("0", "", None)
    urban = func.startswith("1")
    busy = adt >= 10000 or func in ("01", "02", "11", "12", "14") or nhs
    return {
        "adt": adt, "trucks_pct": trucks, "trucks_per_day": round(adt * trucks / 100), "lanes": lanes,
        "direction": {"1": "one-way", "2": "two-way", "3": "one lane for two-way traffic"}.get(direction, "two-way"),
        "single_lane": lanes == 1 and direction != "1",
        "detour_km": _num(b["DETOUR_KILOS_019"]), "route_class": FUNC.get(func, f"class {func}"), "urban": urban,
        "busy_route": busy, "nhs": nhs, "status_041": b["OPEN_CLOSED_POSTED_041"],
        "under": UNDER.get((b["SERVICE_UND_042B"] or "").strip(), "unknown"),
        "boston": b["TOWN"].upper() in ("BOSTON",), "county": b["COUNTY_CODE_003"],
        "district": b["HIGHWAY_DISTRICT_002"],
    }


def posted_nearby(con, b, radius_km):
    """Load-posted or poor bridges near enough to be on the detour. A proxy: we have no road network."""
    here = latlon(b)
    if not here or radius_km <= 0:
        return []
    out = []
    for o in con.execute("SELECT * FROM src.derived_bridges WHERE OPEN_CLOSED_POSTED_041 IN ('P','R','B','K') "
                         "AND STRUCTURE_NUMBER_008 != ?", (b["STRUCTURE_NUMBER_008"],)):
        p = latlon(o)
        if p and km(here, p) <= radius_km:
            out.append({"bridge": o["STRUCTURE_NUMBER_008"][:9], "town": o["TOWN"], "km": round(km(here, p), 1),
                        "status": {"P": "load posted", "R": "posted (other)", "B": "open pending action",
                                   "K": "closed"}[o["OPEN_CLOSED_POSTED_041"]],
                        "carries": " ".join((o["FACILITY_CARRIED_007"] or "").split()).title()})
    return sorted(out, key=lambda x: x["km"])[:3]


# ---------------- jobs and phases ----------------
def jobs_for(con, key):
    out = []
    for d in con.execute("SELECT * FROM drafts WHERE bridge_key=? AND type='work_order' AND status!='rejected' "
                         "AND draft_id NOT IN (SELECT draft_id FROM assignments WHERE draft_id IS NOT NULL)", (key,)):
        j = json.loads(d["content_json"])
        f = con.execute("SELECT * FROM findings WHERE finding_id=?", (j["finding"]["finding_id"],)).fetchone()
        if not f:
            continue
        crit = f["severity_raw"] == "Critical"
        w = WORK.get(f["element"], ("repair", False, False, False, False))
        desc = (f["description"] or "").lower()
        needs_road = w[1] or (f["element"] == "Culvert barrel" and ("void" in desc or "roadway" in desc))
        h = crewlib.job_hours(f["element"], crit)
        est = j.get("cost_estimate") or {}
        out.append({"draft_id": d["draft_id"], "element": f["element"], "work": w[0], "description": f["description"],
                    "qty": f["qty"], "unit": f["unit"], "severity": f["severity_raw"], "urgency": f["urgency_raw"],
                    "critical": crit, "needs_road": needs_road, "winter_sensitive": w[2], "contract": w[3] or crit,
                    "in_stream": w[4], "hours": h["hours"] if h else 16.0,
                    "hours_basis": h["basis"] if h else "default 16 h (no history for this work type)",
                    "cost": est.get("median"), "cost_note": est.get("needs_estimator"),
                    "report": f["report_id"], "page": f["page"], "status": d["status"]})
    return out


def phase_of(job, today):
    """When a job may start, and why."""
    if job["critical"]:
        if job["winter_sensitive"] and cal.in_winter(today):
            return today, "now-temporary", ("Critical: make safe now with temporary measures (shoring, plating, load or "
                                             "lane restriction); permanent concrete repair after the winter restriction.")
        return today, "now", "Critical finding: MassDOT BIH 4.7.3 requires action now; the 1-month follow-up has passed."
    if job["in_stream"]:
        return LOW_FLOW_START, "low-flow", ("In-stream work in the summer low-flow season (from Jul 1) when water is low "
                                            "and fish time-of-year limits usually allow it; confirm with environmental permitting.")
    if job["winter_sensitive"] and cal.in_winter(today):
        return cal.spring_start(today), "spring", (f"Concrete, asphalt and joint work cannot be done in-house {cal.WINTER}; "
                                                   "materials do not cure and asphalt plants are closed.")
    return today, "now", "Severe finding, not limited by season: schedule with the next available crew."


PHASE_LABEL = {"now": "Now", "now-temporary": "Now (make safe)", "spring": "Spring", "low-flow": "Summer low flow"}


# ---------------- traffic options ----------------
def traffic_options(fx, needs_road, days, hours, posted, critical):
    """All ways to handle traffic for this phase, scored by public delay (vehicle-hours)."""
    adt, opts = fx["adt"], []
    trucks_detour = posted and fx["trucks_pct"] >= 3
    if fx["status_041"] == "K":
        return [{"option": "Work while the bridge is closed", "feasible": True, "vehicle_hours": 0, "days": days,
                 "plan": "Bridge is already closed to traffic; no new traffic impact. Goal is to reopen.",
                 "why": "Bridge already closed (NBI Item 41 = K)."}]
    if not needs_road:
        plan = "All lanes stay open. Crew works from below or outside the travel lanes"
        under = fx["under"]
        if "waterway" in under:
            plan += " (access from the bank, a work barge or an under-bridge inspection truck)."
        elif "railroad" in under:
            plan += " (railroad below: track-side work needs railroad flagging and a protection agreement)."
        elif "highway" in under:
            plan += " (road below: overnight lane closures on the road underneath)."
        else:
            plan += "."
        vh = adt * days * 0.3 / 60
        opts.append({"option": "Keep all lanes open, work from below", "feasible": True, "vehicle_hours": round(vh),
                     "days": days, "plan": plan, "why": "Repair does not need the roadway; least disruption."})
        opts.append({"option": "Full closure with detour", "feasible": True, "vehicle_hours": round(adt * days * fx["detour_km"] / DETOUR_KMH * 60 / 60),
                     "days": days, "plan": "", "why": "Not needed: the work is below the deck."})
        return opts
    # roadway needed
    if fx["single_lane"]:
        opts.append({"option": "Alternate one lane with signals", "feasible": False, "vehicle_hours": None, "days": days,
                     "plan": "", "why": "Single-lane bridge: no lane left to alternate traffic on."})
    elif fx["direction"] == "two-way" and fx["lanes"] <= 2:
        ok = adt <= 12000
        opts.append({"option": "Alternate one lane with temporary signals", "feasible": ok,
                     "vehicle_hours": round(adt * days * 4 / 60) if ok else None, "days": days,
                     "plan": f"One lane open, temporary signals alternate directions; about 4 minutes of delay per vehicle.",
                     "why": "Works up to about 12,000 vehicles/day." if ok else
                     f"{adt:,} vehicles/day is too many for one alternating lane (queues for kilometres)."})
    else:
        peak_ok = adt < 20000
        opts.append({"option": "Close one lane, off-peak hours (9 am - 3 pm)", "feasible": peak_ok,
                     "vehicle_hours": round(adt * 0.35 * days * 2 / 60) if peak_ok else None, "days": days,
                     "plan": f"{fx['lanes'] - 1} of {fx['lanes']} lanes stay open; closure only between peaks.",
                     "why": "Enough lanes remain for midday traffic." if peak_ok else
                     f"{adt:,} vehicles/day: a daytime lane closure backs up the network."})
    nd = math.ceil(days / NIGHT_PRODUCTIVITY)
    night_ok = adt >= 5000
    opts.append({"option": "Nights only (9 pm - 5 am)", "feasible": night_ok,
                 "vehicle_hours": round(adt * NIGHT_SHARE * nd * 1.5 / 60) if night_ok else None, "days": nd,
                 "plan": f"Work at night only; takes about {nd} nights instead of {days} days; night pay premium (estimator to price).",
                 "why": "Busy route: night work avoids daytime traffic." if adt >= 5000 else
                 f"Only {adt:,} vehicles/day: night premium and noise not justified."})
    detour_min = fx["detour_km"] / DETOUR_KMH * 60
    vh_full = adt * days * detour_min / 60
    full_ok = fx["detour_km"] > 0 and not (trucks_detour and not fx["single_lane"]) and not fx["nhs"]
    why = []
    if fx["detour_km"] <= 0:
        why.append("No detour length recorded (NBI Item 19)")
    if fx["nhs"]:
        why.append("Interstate / national highway network: full closure needs a regional traffic plan")
    if trucks_detour:
        why.append(f"Detour may send {fx['trucks_per_day']} trucks/day over {posted[0]['status']} bridge "
                   f"{posted[0]['bridge']} ({posted[0]['town']}, {posted[0]['km']} km away)")
    opts.append({"option": f"Full closure with {fx['detour_km']:g} km signed detour", "feasible": full_ok,
                 "vehicle_hours": round(vh_full * (1.3 if trucks_detour else 1)) if full_ok else None, "days": days,
                 "plan": f"Bridge closed for {days} working day(s); signed detour of {fx['detour_km']:g} km "
                         f"(about {detour_min:.0f} extra minutes per trip).",
                 "why": "; ".join(why) or "Fastest for the crew; every vehicle takes the detour."})
    return opts


def choose(opts):
    feasible = [o for o in opts if o["feasible"] and o["plan"]]
    return min(feasible, key=lambda o: (o["vehicle_hours"], o["days"])) if feasible else None


# ---------------- crews across all bridges ----------------
class Board:
    """Weekly free hours per crew (after booked work and queue), shared by all decisions."""

    def __init__(self, con, weeks=52):
        t = db.TODAY
        first = t + timedelta(days=7 - t.weekday()) if t.weekday() >= 5 else t  # weekend: start next Monday
        rows = crewlib.availability(con, weeks=weeks, need="Any work", start=first)
        self.start = date.fromisoformat(rows[0]["week"])
        self.free = defaultdict(list)
        self.per_week = {}
        self.used = defaultdict(lambda: defaultdict(float))
        for r in rows:
            self.free[r["crew"]].append(r["free_h"])
            self.per_week[r["crew"]] = r["per_week"]
        self.weeks = weeks

    def week(self, d: date) -> int:
        return max(0, (d - self.start).days // 7)

    def place(self, crew, hours, earliest: date, critical: bool):
        """Earliest contiguous run of weeks with enough free hours. Critical work takes the crew now (bumps)."""
        w0 = self.week(earliest)
        if critical:
            left, w, bumped = hours, w0, 0.0
            first = None
            while left > 0 and w < self.weeks:
                room = self.per_week[crew] - self.used[crew][w]  # other critical work already took part of this week
                take = min(left, max(0.0, room))
                if take <= 0:
                    w += 1
                    continue
                first = w if first is None else first
                bumped += max(0.0, take - self.free[crew][w])
                self.free[crew][w] = max(0.0, self.free[crew][w] - take)
                self.used[crew][w] += take
                left -= take
                w += 1
            return (first if first is not None else w0), w - 1, round(bumped, 1)
        for s in range(w0, self.weeks):
            acc, w = 0.0, s
            while w < self.weeks and self.free[crew][w] > 0 and acc < hours:
                acc += self.free[crew][w]
                w += 1
            if acc >= hours:
                left = hours
                for x in range(s, w):
                    take = min(left, self.free[crew][x])
                    self.free[crew][x] -= take
                    self.used[crew][x] += take
                    left -= take
                return s, w - 1, 0.0
        return None

    def trial(self, crew, hours, earliest, critical):
        """Where it would land, without booking it."""
        saved = (list(self.free[crew]), dict(self.used[crew]))
        r = self.place(crew, hours, earliest, critical)
        self.free[crew], self.used[crew] = saved[0], defaultdict(float, saved[1])
        return r


def crews_for(district, contract):
    d = {"01": "D1", "06": "D6"}.get(district, "D6")
    note = None if district in ("01", "06") else f"No District {int(district)} crew in the calendar; D6 crews cover it."
    names = [f"{d}-CONTRACTOR"] if contract else [f"{d}-BRG1", f"{d}-BRG2", f"{d}-BRG3", f"{d}-CONTRACTOR"]
    return names, note


# ---------------- one bridge ----------------
def decide_bridge(con, board, key, today, forced=None):
    b = con.execute("SELECT * FROM src.derived_bridges WHERE substr(STRUCTURE_NUMBER_008,1,9)=?", (key,)).fetchone()
    pr = con.execute("SELECT * FROM priorities WHERE bridge_key=?", (key,)).fetchone()
    jobs = jobs_for(con, key)
    if not jobs:
        return None
    fx = facts(con, b)
    posted = posted_nearby(con, b, max(fx["detour_km"] * 0.6, 3)) if fx["detour_km"] > 0 else []
    storms = cal.winter_storms_per_season(fx["county"])

    groups = defaultdict(list)
    reasons = {}
    for j in jobs:
        start, ph, why = phase_of(j, today)
        groups[(ph, start)].append(j)
        reasons[ph] = why
    phases, alternatives_all, holidays_all = [], [], []
    for (ph, start), js in sorted(groups.items(), key=lambda kv: kv[0][1]):
        crit = any(j["critical"] for j in js)
        contract = any(j["contract"] for j in js)
        needs_road = any(j["needs_road"] for j in js) and ph != "now-temporary"
        if ph == "now-temporary":
            needs_road = any(j["needs_road"] for j in js)
        hours = round(sum(j["hours"] for j in js), 1)
        names, crew_note = crews_for(fx["district"], contract)
        names = [n for n in names if n in board.per_week]
        # traffic option first (it sets duration), using the crew's daily hours
        per_day = max(board.per_week.get(names[0], 40) / 5, 8)
        days = max(1, math.ceil(hours / per_day))
        if ph in ("now", "now-temporary") and cal.in_winter(today):
            days = math.ceil(days * 1.2)  # winter weather buffer
        opts = traffic_options(fx, needs_road, days, hours, posted, crit)
        pick = next((o for o in opts if o["option"] == forced), None) if forced else None
        pick = pick or choose(opts)
        days = pick["days"] if pick else days
        # holidays: busy routes avoid windows unless critical
        traffic_hit = pick and pick["vehicle_hours"] and pick["option"] != "Keep all lanes open, work from below"
        hol_note = []
        if traffic_hit and not crit:
            new_start, skipped = cal.next_clear_start(start, days + 2, fx["busy_route"], fx["boston"])
            if skipped:
                hol_note.append(f"Moved to {new_start:%b %d} to stay clear of " + ", ".join(s[2] for s in skipped) + ".")
            start = new_start
        elif traffic_hit and crit:
            hit = cal.blackouts(start, start + timedelta(days=days + 7), fx["busy_route"], fx["boston"])
            if hit:
                hol_note.append("Critical work proceeds through " + ", ".join(h[2] for h in hit) +
                                ": no work Dec 24-26 or Dec 31-Jan 1; lane closures off-peak only.")
        elif not traffic_hit:
            hol_note.append("No lane closures, so holiday restrictions do not apply.")
        # crew: earliest finish among eligible crews
        best = None
        for n in names:
            r = board.trial(n, hours, start, crit)
            if r and (best is None or r[1] < best[1][1]):
                best = (n, r)
        crew, placed = (best[0], board.place(best[0], hours, start, crit)) if best else (None, None)
        if placed:
            s_date = max(start, board.start + timedelta(weeks=placed[0]))
            while not cal.workday(s_date):
                s_date += timedelta(days=1)
            e_date = _workdays(s_date, days)
            last_week_end = board.start + timedelta(weeks=placed[1], days=4)  # crew time is spread over these weeks
            if placed[1] > placed[0] and last_week_end > e_date:
                e_date = last_week_end
                while not cal.workday(e_date):
                    e_date -= timedelta(days=1)
            bumped = placed[2]
        else:
            s_date = e_date = None
            bumped = 0
        cost = sum(j["cost"] or 0 for j in js)
        weather = []
        if s_date and cal.in_winter(s_date):
            weather.append(f"Winter work: about {storms:g} winter storm events per season in this county (NOAA); "
                           "20% weather buffer included. Steel, shoring and bearing work can continue in cold.")
        if ph == "spring":
            weather.append("Concrete, asphalt and joints wait for Apr 1: they need temperatures above about 40 F to cure.")
        if ph == "low-flow":
            weather.append("Scheduled for summer low water: safer access and better riprap placement.")
        phases.append({
            "phase": ph, "label": PHASE_LABEL[ph], "why_when": reasons[ph], "jobs": js, "hours": hours,
            "crew": crew, "crew_note": crew_note, "start": s_date.isoformat() if s_date else None,
            "end": e_date.isoformat() if e_date else None, "days": days, "bumped_hours": bumped,
            "traffic": pick, "options": opts, "holidays": hol_note, "weather": weather,
            "cost": round(cost), "cost_unpriced": sum(1 for j in js if not j["cost"]), "critical": crit,
        })
    return build_text(con, key, b, pr, fx, posted, phases)


def build_text(con, key, b, pr, fx, posted, phases):
    first = phases[0]
    crit = any(p["critical"] for p in phases)
    verdict = "ACT NOW" if crit else ("SCHEDULE" if any(p["phase"] == "now" for p in phases) else "PLAN FOR SEASON")
    parts = []
    for p in phases:
        t = p["traffic"]["option"].lower() if p["traffic"] else "traffic plan needed"
        works = sorted({j["work"] for j in p["jobs"]})
        when = f"{date.fromisoformat(p['start']):%b %d}-{date.fromisoformat(p['end']):%b %d}" if p["start"] else "no crew slot"
        parts.append(f"{p['label']}: {', '.join(works)} by {p['crew'] or 'unassigned'}, {when}, {t}")
    headline = "; ".join(parts) + "."

    consequences = {"traffic": [], "trucks": [], "transit": [], "emergency": [], "crews": [], "cost": []}
    for p in phases:
        t = p["traffic"]
        if t:
            consequences["traffic"].append(f"{p['label']}: {t['plan']} Public delay about {t['vehicle_hours']:,} vehicle-hours "
                                           f"over {t['days']} day(s).")
        if t and "closure with" in t["option"]:
            consequences["trucks"].append(f"{fx['trucks_per_day']} trucks/day take the {fx['detour_km']:g} km detour.")
            consequences["emergency"].append(f"Notify fire, EMS and police: response across the river/road adds about "
                                             f"{fx['detour_km'] / DETOUR_KMH * 60:.0f} minutes during the closure.")
        if p["bumped_hours"]:
            consequences["crews"].append(f"{p['crew']}: {p['bumped_hours']:g} h of already-booked work slips to make room "
                                         "(critical work goes first).")
        if p["crew_note"]:
            consequences["crews"].append(p["crew_note"])
    if posted:
        consequences["trucks"].append("Nearby posted/weak bridges a detour could use: " + "; ".join(
            f"{x['bridge']} {x['town']} ({x['status']}, {x['km']} km)" for x in posted) + ". Detour signing must keep trucks off them.")
    if fx["urban"] and fx["adt"] >= 5000:
        consequences["transit"].append("Urban arterial: likely on a bus route. Transit routes are not loaded in this demo; "
                                       "confirm with the MBTA/regional transit authority and post rider notices before work starts.")
    elif any(p["traffic"] and p["traffic"]["vehicle_hours"] for p in phases):
        consequences["transit"].append("Rural road: no fixed-route transit expected. Notify the school district (school bus routes).")
    else:
        consequences["transit"].append("No transit impact: lanes stay open.")
    if "railroad" in fx["under"]:
        consequences["transit"].append("Railroad below: coordinate track protection with the railroad (commuter rail/freight).")
    total = sum(p["cost"] for p in phases)
    unpriced = sum(p["cost_unpriced"] for p in phases)
    consequences["cost"].append(f"Repair estimate about ${total:,.0f} from MassDOT bid prices"
                                + (f"; {unpriced} item(s) still need an estimator." if unpriced else "."))
    for p in phases:
        if p["traffic"] and "Nights" in p["traffic"]["option"]:
            consequences["cost"].append("Night work adds a labor premium (not in the bid data; estimator to price).")

    alternatives = []
    for p in phases:
        for o in p["options"]:
            if p["traffic"] and o["option"] == p["traffic"]["option"]:
                continue
            verdict_o = "not possible" if not o["feasible"] else (
                f"more delay ({o['vehicle_hours']:,} vehicle-hours)" if o["vehicle_hours"] is not None else "not chosen")
            alternatives.append({"phase": p["label"], "option": o["option"], "verdict": verdict_o, "why": o["why"]})
    late = [p for p in phases if p["critical"] and p["start"] and
            date.fromisoformat(p["start"]) > db.TODAY + timedelta(days=7)]
    if late:
        p = late[0]
        consequences["crews"].insert(0, f"{p['crew']} is taken by other critical bridges until {date.fromisoformat(p['start']):%b %d}. "
                                        "Recommended: call in a second emergency contractor (on-call contract) so this starts this week.")
    if crit:
        alternatives.append({"phase": "All", "option": "Wait for spring or the next inspection", "verdict": "not allowed",
                             "why": "Critical finding: MassDOT BIH 4.7.3 requires action and a 1-month follow-up."})
    elif any(p["phase"] == "now" for p in phases):
        alternatives.append({"phase": "All", "option": "Defer all work to the next inspection cycle", "verdict": "not recommended",
                             "why": "Severe/ASAP findings get worse each winter (freeze-thaw, salt); the repair grows and costs more."})

    flags = [dict(r) for r in con.execute(
        "SELECT rule_id, rule_cite, severity, message, report_id FROM flags WHERE bridge_key=? AND status='open' "
        "ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END", (key,))]
    forms = [dict(r) for r in con.execute(
        "SELECT draft_id, type, status, required_role FROM drafts WHERE bridge_key=? AND type!='work_order'", (key,))]
    return {
        "bridge": key, "bdept": f"{key[0]}-{key[1:3]}-{key[3:6]}", "bin": key[6:], "town": b["TOWN"].title(),
        "name": bridge_name(b), "rank": pr["rank"], "score": round(pr["score"]), "verdict": verdict, "critical": crit,
        "headline": headline, "facts": fx, "phases": phases, "consequences": consequences, "alternatives": alternatives,
        "flags": flags, "forms": forms, "total_cost": total, "posted_nearby": posted,
        "critical_done_by": max((p["end"] for p in phases if p["critical"] and p["end"]), default=None),
        "needs_extra_crew": bool(late),
    }


# ---------------- all bridges ----------------
def portfolio(board, decisions, weeks=26):
    crews = sorted(board.per_week)
    used = {c: [round(board.used[c][w], 1) for w in range(weeks)] for c in crews}
    free = {c: [round(board.free[c][w], 1) for w in range(weeks)] for c in crews}
    parallel = [sum(1 for c in crews if used[c][w] > 0) for w in range(weeks)]
    idle = sum(1 for c in crews for w in range(weeks) if free[c][w] >= board.per_week[c] * 0.5)
    return {"weeks": [(board.start + timedelta(weeks=w)).isoformat() for w in range(weeks)], "crews": crews,
            "decision_hours": used, "free_hours": free, "crews_in_parallel": parallel, "idle_crew_weeks": idle,
            "critical_done_by": max((d["critical_done_by"] for d in decisions if d["critical_done_by"]), default=None),
            "total_cost": sum(d["total_cost"] for d in decisions),
            "extra_crew_needed": [d["bridge"] for d in decisions if d.get("needs_extra_crew")]}


def run(verbose=True, overrides=None):
    """Decide every bridge with open work. Signed decisions are kept; their crew time stays booked via assignments."""
    con = db.agent()
    today = db.TODAY
    overrides = overrides or {}
    for r in con.execute("SELECT bridge_key, content_json FROM decisions WHERE status='override'"):
        overrides.setdefault(r[0], json.loads(r[1]).get("forced"))
    board = Board(con)
    keys = [r[0] for r in con.execute(
        "SELECT p.bridge_key FROM priorities p WHERE p.bridge_key IN (SELECT bridge_key FROM drafts WHERE type='work_order') "
        "AND p.bridge_key NOT IN (SELECT bridge_key FROM decisions WHERE status IN ('signed','rejected')) ORDER BY p.rank")]
    # most urgent first: bridges with critical work, then by risk rank
    crit_keys = {r[0] for r in con.execute(
        "SELECT DISTINCT d.bridge_key FROM drafts d JOIN findings f ON f.finding_id=json_extract(d.content_json,'$.finding.finding_id') "
        "WHERE d.type='work_order' AND f.severity_raw='Critical'")}
    order = {k: i for i, k in enumerate(keys)}
    keys.sort(key=lambda k: (k not in crit_keys, order[k]))
    out = []
    con.execute("DELETE FROM decisions WHERE status IN ('proposed','override')")
    for k in keys:
        d = decide_bridge(con, board, k, today, forced=overrides.get(k))
        if not d:
            continue
        d["forced"] = overrides.get(k)
        out.append(d)
        con.execute("INSERT OR REPLACE INTO decisions (decision_id, bridge_key, content_json, status, created_at) VALUES (?,?,?,?,?)",
                    (f"DEC-{k}", k, json.dumps(d, default=str), "override" if d["forced"] else "proposed", db.now()))
    pf = portfolio(board, out)
    con.execute("INSERT OR REPLACE INTO decisions (decision_id, bridge_key, content_json, status, created_at) VALUES (?,?,?,?,?)",
                ("PORTFOLIO", None, json.dumps(pf, default=str), "summary", db.now()))
    db.audit(con, "agent", "system", "decide", "decisions", detail={"decisions": len(out)})
    con.commit()
    if verbose:
        for d in out[:12]:
            print(f"#{d['rank']:>3} {d['verdict']:<15} {d['bdept']} {d['town']:<15} {d['headline'][:150]}")
        print(f"{len(out)} decisions; critical work done by {pf['critical_done_by']}; "
              f"crews in parallel (first 8 weeks): {pf['crews_in_parallel'][:8]}; total ${pf['total_cost']:,.0f}")
    acceptance(con, out)
    return out


def acceptance(con, out):
    by = {d["bridge"]: d for d in out}
    for d in out:
        for p in d["phases"]:
            if p["critical"]:
                assert p["start"], f"{d['bridge']} critical has no slot"
                if date.fromisoformat(p["start"]) > db.TODAY + timedelta(days=7):
                    assert d["needs_extra_crew"], f"{d['bridge']} critical starts late without an extra-crew recommendation"
            for j in p["jobs"]:
                if j["contract"]:
                    assert p["crew"] and "CONTRACTOR" in p["crew"], f"{d['bridge']} contract work on {p['crew']}"
            if p["phase"] == "spring" and p["crew"] and "CONTRACTOR" not in p["crew"]:
                assert not cal.in_winter(date.fromisoformat(p["start"])), f"{d['bridge']} in-house concrete in winter"
            assert p["traffic"] is not None, f"{d['bridge']} has no feasible traffic plan"
    a = by.get("A130010KB")
    if a:
        assert a["verdict"] == "ACT NOW" and a["phases"][0]["traffic"]["option"].startswith("Keep all lanes"), "Ashfield scour"
    print("E acceptance checks passed")


if __name__ == "__main__":
    run()
