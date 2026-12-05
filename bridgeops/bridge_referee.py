"""BridgeReferee: a local, SimOps-style referee for one week of bridge maintenance.

It loads a board built by build_board.py and serves the same kind of seat tools SimOps does. The seat comes
from the bearer token, never from a name. Every move is checked against the rules; a refusal names the rules and
offers alternatives; a change is applied only when every party that must sign has signed; every call is logged
so verify() can replay the week from the log alone.

Seats: one per crew, plus "engineer" (the District Bridge Engineer, the human sign-off).
Days: 0..4 = Monday..Friday of the planning week.

Rules
  zone_exclusive      one crew per bridge per day (one lane closure); that crew may do several jobs there
  crew_limit          a crew's planned hours per day stay within HOURS_PER_WEEK_AVAILABLE / 5
  skill_match         only crews whose CAN_DO covers the work (contractor-only work goes to the contractor)
  winter_restriction  no deck concrete or joint work by in-house crews Dec 1 - Mar 31 (baked into allowed_trades)
  precedence          emergency shoring on a bridge comes before any other work on it
  not_yours           a crew can only place its own tasks; others go through a handoff
  engineer_signoff    changes to Emergency / Repair work, or on Poor or posted bridges, need the engineer

Traffic rules (only when the board carries a "traffic" section, from traffic.py via build_board.py --traffic)
  holiday_moratorium  no lane closure on a holiday or on the working day before one (holiday travel); Emergency
                      work is exempt (it still counts toward the budget others see)
  detour_conflict     two closures the same day may not send traffic onto each other: if bridge B lies on bridge
                      A's alternate route, A and B are not closed on the same day
  traffic_budget      the delay all closures in a district add on one day (vehicle-hours, from ADT x detour) stays
                      within the district's daily budget (Emergency work exempt)
  incident_on_detour  a live incident (crash, water main, event) reported by the Highway Operations Center blocks
                      closures whose detour runs through it on that day; committed work it hits is bumped back to
                      the crew to re-plan
  traffic_signoff     closures whose daily delay is over the sign-off threshold need the "traffic" seat (the
                      Highway Operations Center) to sign as well
  Moves the referee offers as alternatives are the feasible days with the least added delay.

Invariants checked by verify()
  I1 no bridge has two crews on one day          I4 precedence holds for every placed task
  I2 no crew is over its daily hours             I5 every applied change carries every required signature
  I3 every placed task is on an allowed crew     I6 replaying the log from the start gives the same board
  I7 (traffic boards) no placed closure breaks a traffic rule
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import secrets
from typing import Any

DAYS = 5
WRITES = ("propose", "request_handoff", "accept_handoff", "reject_handoff", "commit_week", "report_incident")
TRAFFIC_RULES = ["holiday_moratorium", "detour_conflict", "traffic_budget", "incident_on_detour", "traffic_signoff"]


def point_to_path_m(p, path):
    """Shortest distance in metres from (lat, lon) p to a polyline of [lat, lon] points (local flat frame)."""
    best = 1e18
    for a, b in zip(path, path[1:]):
        k = math.cos(math.radians(a[0])) * 6_371_000
        bx, by = math.radians(b[1] - a[1]) * k, math.radians(b[0] - a[0]) * 6_371_000
        px, py = math.radians(p[1] - a[1]) * k, math.radians(p[0] - a[0]) * 6_371_000
        L = bx * bx + by * by
        t = 0 if L == 0 else max(0.0, min(1.0, (px * bx + py * by) / L))
        best = min(best, math.hypot(px - t * bx, py - t * by))
    return best


def refusal(reason: str, explain: str, **extra) -> dict[str, Any]:
    return {"ok": False, "status": "rejected", "reason": reason, "explain": explain, **extra}


class BridgeReferee:
    def __init__(self, board: dict[str, Any], tokens: dict[str, str] | None = None):
        self.source = board
        self.week = board["week_start"]
        self.day_names = board["days"]
        self.crews = {c: dict(b) for c, b in board["briefs_private"].items()}
        self.traffic = board.get("traffic")
        self.seats = list(self.crews) + ["engineer"] + (["traffic"] if self.traffic else [])
        self.incidents: list[dict] = []
        self.bumped: list[dict] = []
        self.tokens = tokens or {s: f"sk-bridge-{s.lower()}-{secrets.token_hex(6)}" for s in self.seats}
        self.seat_of = {t: s for s, t in self.tokens.items()}
        self.tasks: dict[str, dict] = {}
        for t in board["tasks"]:
            t = copy.deepcopy(t)
            t["zone"] = t["allowed_zones"][0]
            t["days"] = None
            t["status"] = "unscheduled"
            self.tasks[t["id"]] = t
        for t in self.tasks.values():
            t["duration"] = self.dur(t, t["trade"])
        self.threads: dict[str, dict] = {}
        self.version = 1
        self.closed = False
        self.log: list[dict] = []
        self.commits: list[dict] = []

    # -- public entry point ---------------------------------------------------------------------------

    def call(self, token: str | None, tool: str, args: dict[str, Any]) -> dict[str, Any]:
        seat = self.seat_of.get(token or "")
        if seat is None:
            return refusal("unauthorized", "No valid seat token came with the request; the seat comes from the "
                                           "token, never from a name.")
        fn = getattr(self, "t_" + tool, None)
        if fn is None:
            return refusal("unknown_tool", f"No tool {tool!r}.")
        result = fn(seat, copy.deepcopy(dict(args or {})))
        result.setdefault("board_version", self.version)
        result = json.loads(json.dumps(result))  # a snapshot: later state changes must never alter a sent answer
        self.log.append({"n": len(self.log) + 1, "seat": seat, "tool": tool, "args": copy.deepcopy(args),
                         "ok": bool(result.get("ok")), "status": result.get("status"),
                         "reason": result.get("reason"), "thread": result.get("thread")})
        return result

    # -- reads ----------------------------------------------------------------------------------------

    def t_get_board(self, seat, args):
        mine = seat if seat in self.crews else None
        tasks = [{**{k: t[k] for k in ("id", "trade", "label", "zone", "days", "duration", "est_hours", "status",
                                       "category", "priority", "allowed_trades", "predecessors", "why")},
                  "bumped": t.get("bumped")}
                 for t in sorted(self.tasks.values(), key=lambda t: -t["priority"])
                 if mine is None or t["trade"] == mine or t["status"] != "unscheduled"
                 or any(mine in th["parties"] and t["id"] == th["task"] for th in self.threads.values())]
        return {"ok": True, "status": "ok", "you": seat, "week": self.week, "days": list(range(DAYS)),
                "day_names": self.day_names, "closed": self.closed, "tasks": tasks,
                "threads": [self._thread_view(th) for th in self.threads.values()],
                "rules": ["zone_exclusive", "crew_limit", "skill_match", "winter_restriction", "precedence",
                          "not_yours", "engineer_signoff"] + (TRAFFIC_RULES if self.traffic else []),
                "traffic_days": self.traffic["days"] if self.traffic else None,
                "incidents": list(self.incidents)}

    def t_my_brief(self, seat, args):
        if seat == "traffic":
            return {"ok": True, "status": "ok", "trade": seat,
                    "brief": {"role": "MassDOT Highway Operations Center", "signs": "closures over "
                              f"{self.traffic['signoff_vh']} vehicle-hours of delay a day", "reports": "incidents"}}
        if seat == "engineer":
            return {"ok": True, "status": "ok", "trade": seat,
                    "brief": {"role": "District Bridge Engineer", "signs": "Emergency/Repair work and work on "
                              "Poor or posted bridges"}}
        brief = dict(self.crews[seat])
        brief["hours_per_day"] = brief["hours_per_week"] / DAYS
        brief["load_by_day"] = self._load(seat, committed_only=True)
        return {"ok": True, "status": "ok", "trade": seat, "brief": brief}

    def t_simulate_plan(self, seat, args):
        th = self.threads.get(args.get("thread", ""))
        if th is None:
            return refusal("no_thread", "No such thread.")
        conflicts = self._check(th["task"], th["to"], th["days"], ignore=th["task"])
        return {"ok": True, "status": "simulated", "thread": th["id"], "hard_violations": len(conflicts),
                "conflicts": conflicts}

    # -- writes ---------------------------------------------------------------------------------------

    def t_propose(self, seat, args):
        if self.closed:
            return refusal("week_closed", "The week is closed; nothing more can change.")
        t = self.tasks.get(args.get("task", ""))
        if t is None:
            return refusal("no_task", "No such task.")
        if t["trade"] != seat:
            return refusal("not_yours", f"{t['id']} belongs to {t['trade']}; ask for a handoff instead.",
                           conflicts=[{"rule": "not_yours"}])
        if t["status"] != "unscheduled":
            return refusal("not_open", f"{t['id']} is already {t['status']}.")
        days = self._days(args.get("days"), t, seat)
        if days is None:
            return refusal("invalid_assignment", f"days must be [first, last] within 0..4 spanning {self.dur(t, seat)} days.",
                           conflicts=[{"rule": "invalid_assignment"}])
        conflicts = self._check(t["id"], seat, days)
        if conflicts:
            return {"ok": False, "status": "conflict", "reason": conflicts[0]["rule"], "conflicts": conflicts,
                    "alternatives": self._alternatives(t, seat)}
        return self._open(kind="place", author=seat, task=t["id"], to=seat, days=days)

    def t_request_handoff(self, seat, args):
        if self.closed:
            return refusal("week_closed", "The week is closed; nothing more can change.")
        t = self.tasks.get(args.get("task", ""))
        to = args.get("to_trade")
        if t is None or to not in self.crews:
            return refusal("invalid_assignment", "Unknown task or crew.", conflicts=[{"rule": "invalid_assignment"}])
        if t["trade"] != seat:
            return refusal("not_yours", f"Only {t['trade']} can hand {t['id']} off.", conflicts=[{"rule": "not_yours"}])
        if t["status"] != "unscheduled":
            return refusal("not_open", f"{t['id']} is already {t['status']}.")
        days = self._days(args.get("days"), t, to)
        if days is None:
            return refusal("invalid_assignment", f"days must be [first, last] within 0..4 spanning {self.dur(t, to)} days.",
                           conflicts=[{"rule": "invalid_assignment"}])
        conflicts = self._check(t["id"], to, days)
        if conflicts:
            return {"ok": False, "status": "conflict", "reason": conflicts[0]["rule"], "conflicts": conflicts,
                    "alternatives": self._alternatives(t, seat)}
        return self._open(kind="handoff", author=seat, task=t["id"], to=to, days=days,
                          note=str(args.get("note", ""))[:240])

    def t_accept_handoff(self, seat, args):
        th = self.threads.get(args.get("thread", ""))
        if self.closed:
            return refusal("week_closed", "The week is closed; nothing more can change.")
        if th is None or th["kind"] != "handoff":
            return refusal("no_thread", "No such handoff.")
        if th["status"] != "open":
            return refusal("not_open", f"Thread {th['id']} is {th['status']}.", thread=th["id"])
        if seat != th["to"]:
            return refusal("not_party", "Only the receiving crew can accept.", thread=th["id"])
        th["status"] = "accepted"
        return {"ok": True, "status": "accepted", "thread": th["id"], "waiting_for": self._waiting(th)}

    def t_reject_handoff(self, seat, args):
        th = self.threads.get(args.get("thread", ""))
        if th is None or th["status"] != "open" or seat != th["to"]:
            return refusal("not_open", "Nothing to reject.", thread=args.get("thread"))
        th["status"] = "rejected"
        th["reason"] = str(args.get("reason", ""))[:240]
        return {"ok": True, "status": "rejected_by_party", "thread": th["id"]}

    def t_commit_week(self, seat, args):
        th = self.threads.get(args.get("thread", ""))
        if self.closed:
            return refusal("week_closed", "The week is closed; nothing more can change.", thread=args.get("thread"))
        if th is None:
            return refusal("no_thread", "No such thread.")
        if th["status"] == "committed":
            return refusal("not_open", f"Thread {th['id']} is already committed.", thread=th["id"])
        if th["kind"] == "handoff" and th["status"] != "accepted":
            return refusal("not_agreed", "The receiving crew has not accepted this handoff.", thread=th["id"])
        if th["status"] not in ("open", "accepted"):
            return refusal("not_open", f"Thread {th['id']} is {th['status']}.", thread=th["id"])
        if seat not in th["required"]:
            return refusal("not_party", f"{seat} is not a party to {th['id']}.", thread=th["id"])
        if seat in th["signatures"]:
            return refusal("already_signed", f"{seat} already signed {th['id']}.", thread=th["id"],
                           signatures=list(th["signatures"]))
        conflicts = self._check(th["task"], th["to"], th["days"])
        if conflicts:
            th["status"] = "stale"
            return {"ok": False, "status": "conflict", "reason": conflicts[0]["rule"], "conflicts": conflicts,
                    "thread": th["id"]}
        th["signatures"].append(seat)
        waiting = self._waiting(th)
        if waiting:
            return {"ok": True, "status": "signed", "thread": th["id"], "signatures": list(th["signatures"]),
                    "waiting_for": waiting}
        self._apply(th)
        return {"ok": True, "status": "committed", "thread": th["id"], "signatures": list(th["signatures"]),
                "board_version": self.version}

    def t_report_incident(self, seat, args):
        """Highway Operations Center only: an incident (crash, road closure, roadworks) on one or more days, at a
        point or along a road (path of [lat, lon]). Closures whose detour runs within radius_m of it, or that sit on
        it, cannot use those days; committed ones are bumped back to their crew."""
        if not self.traffic:
            return refusal("no_traffic", "This board has no traffic layer.")
        if seat != "traffic":
            return refusal("not_party", "Only the Highway Operations Center reports incidents.")
        if self.closed:
            return refusal("week_closed", "The week is closed; nothing more can change.")
        try:
            days = [int(d) for d in (args["days"] if "days" in args else [args["day"]])]
            path = [[float(p[0]), float(p[1])] for p in args["path"]] if args.get("path") else \
                [[float(args["lat"]), float(args["lon"])]]
        except (KeyError, TypeError, ValueError, IndexError):
            return refusal("invalid_assignment", "incident needs day or days, and lat/lon or path")
        days = sorted({d for d in days if 0 <= d < DAYS})
        if not days or not path:
            return refusal("invalid_assignment", "days must be within 0..4")
        radius = float(args.get("radius_m", 150))
        probe = path[:: max(1, len(path) // 25)] + [path[-1]]
        hit = []
        for z, b in self.traffic["bridges"].items():
            detour = b.get("route", {}).get("detour_path") or []
            on_road = point_to_path_m((b["lat"], b["lon"]), path if len(path) > 1 else path * 2) < radius
            on_detour = detour and min(point_to_path_m(q, detour) for q in probe) < radius
            if on_road or on_detour:
                hit.append(z)
        inc = {"id": f"INC{len(self.incidents) + 1}", "days": days, "lat": path[len(path) // 2][0],
               "lon": path[len(path) // 2][1], "radius_m": radius, "note": str(args.get("note", ""))[:160],
               "source": str(args.get("source", ""))[:40], "affects": sorted(hit)}
        self.incidents.append(inc)
        bumped = []
        for t in self.tasks.values():
            if t["status"] == "committed" and t["zone"] in hit and any(t["days"][0] <= d <= t["days"][1] for d in days):
                t["status"], t["days"], t["bumped"] = "unscheduled", None, inc["id"]
                bumped.append({"task": t["id"], "crew": t["trade"], "zone": t["zone"]})
        for th in self.threads.values():
            if th["status"] in ("open", "accepted") and self.tasks[th["task"]]["zone"] in hit \
                    and any(th["days"][0] <= d <= th["days"][1] for d in days):
                th["status"] = "stale"
        self.bumped += [{**b, "incident": inc["id"]} for b in bumped]
        if bumped:
            self.version += 1
        return {"ok": True, "status": "incident_recorded", "incident": inc["id"], "affects": inc["affects"],
                "days": days, "bumped": bumped}

    # -- harness (the construction manager's side) ----------------------------------------------------

    def close_week(self) -> dict[str, Any]:
        self.closed = True
        expired = [th["id"] for th in self.threads.values() if th["status"] in ("open", "accepted")]
        for tid in expired:
            self.threads[tid]["status"] = "expired"
        # the close is part of the record: replay must refuse what came after it exactly as the live run did
        self.log.append({"n": len(self.log) + 1, "seat": "_harness", "tool": "close_week", "args": {}, "ok": True,
                         "status": "closed", "reason": None, "thread": None})
        return {"ok": True, "status": "closed", "expired": expired}

    def report(self) -> dict[str, Any]:
        placed = [t for t in self.tasks.values() if t["status"] == "committed"]
        backlog = sorted((t for t in self.tasks.values() if t["status"] != "committed"), key=lambda t: -t["priority"])
        return {"board_version": self.version, "commits": len(self.commits),
                "placed": {t["id"]: {"trade": t["trade"], "zone": t["zone"], "days": t["days"]} for t in placed},
                "backlog": [{"id": t["id"], "trade": t["trade"], "priority": t["priority"], "category": t["category"],
                             "est_hours": t["est_hours"]} for t in backlog],
                "emergencies": {t["id"]: t["status"] for t in self.tasks.values() if t["category"] == "Emergency"},
                "hours_placed": {c: sum(t["est_hours"] for t in placed if t["trade"] == c) for c in self.crews},
                "capacity": {c: b["hours_per_week"] for c, b in self.crews.items()},
                "traffic": self._traffic_report() if self.traffic else None}

    def _traffic_report(self):
        placed = [t for t in self.tasks.values() if t["status"] == "committed"]
        closures = {(t["zone"], d) for t in placed for d in range(t["days"][0], t["days"][1] + 1)}
        by_day = [round(sum(self._delay(z, d) for z, dd in closures if dd == d)) for d in range(DAYS)]
        return {"delay_vh_by_day": by_day, "delay_vh_week": sum(by_day), "budget_vh_per_day":
                self.traffic["budget_vh_per_day"], "moratorium_days": [d for d in range(DAYS)
                                                                        if self.traffic["days"][d]["moratorium"]],
                "incidents": self.incidents, "bumped": self.bumped,
                "bumped_replaced": [b["task"] for b in self.bumped if self.tasks[b["task"]]["status"] == "committed"]}

    def verify(self) -> dict[str, Any]:
        inv = {"I1": True, "I2": True, "I3": True, "I4": True, "I5": True, "I6": True}
        if self.traffic:
            committed = [(t, t["trade"], t["days"]) for t in self.tasks.values() if t["status"] == "committed"]
            inv["I7"] = not any(self._traffic_conflicts(t, d, [h for h in committed if h[0]["id"] != t["id"]])
                                for t, _, d in committed)
        placed = [t for t in self.tasks.values() if t["status"] == "committed"]
        seen: dict[tuple, str] = {}
        for t in placed:
            for d in range(t["days"][0], t["days"][1] + 1):
                if seen.get((t["zone"], d), t["trade"]) != t["trade"]:
                    inv["I1"] = False
                seen[(t["zone"], d)] = t["trade"]
            if t["trade"] not in t["allowed_trades"]:
                inv["I3"] = False
            for p in t["predecessors"]:
                pt = self.tasks.get(p)
                if pt and (pt["status"] != "committed" or pt["days"][1] >= t["days"][0]):
                    inv["I4"] = False
        for c in self.crews:
            if any(h > self._cap(c) + 1e-9 for h in self._load(c, committed_only=True)):
                inv["I2"] = False
        for cm in self.commits:
            if not set(cm["required"]) <= set(cm["signatures"]):
                inv["I5"] = False
        replay = BridgeReferee(self.source, tokens=self.tokens)
        for e in self.log:
            if e["tool"] == "close_week":
                replay.close_week()
            else:
                replay.call(self.tokens[e["seat"]], e["tool"], e["args"])
        inv["I6"] = replay.state_hash() == self.state_hash()
        diff = [i for i, t in self.tasks.items() if [t["trade"], t["days"], t["status"]] !=
                [replay.tasks[i]["trade"], replay.tasks[i]["days"], replay.tasks[i]["status"]]]
        refused_writes = [e for e in self.log if e["tool"] in WRITES and not e["ok"]]
        return {"ok": all(inv.values()), "invariants": inv, "calls": sum(e["seat"] != "_harness" for e in self.log), "refused": len(refused_writes),
                "log_digest": self.log_digest(), "state_hash": self.state_hash(),
                "replay_diff": [{"task": i, "live": [self.tasks[i]["days"], self.tasks[i]["status"]],
                                 "replay": [replay.tasks[i]["days"], replay.tasks[i]["status"]]} for i in diff[:5]]}

    def log_digest(self) -> str:
        return "sha256:" + hashlib.sha256(json.dumps(self.log, sort_keys=True, default=str).encode()).hexdigest()

    def state_hash(self) -> str:
        s = {t["id"]: [t["trade"], t["days"], t["status"]] for t in self.tasks.values()}
        return "sha256:" + hashlib.sha256(json.dumps(s, sort_keys=True).encode()).hexdigest()

    # -- internals ------------------------------------------------------------------------------------

    def dur(self, t, crew):
        """Days the crew needs: its hours spread at no more than its daily limit."""
        return min(DAYS, max(1, math.ceil(t["est_hours"] / self._cap(crew) - 1e-9)))

    def _days(self, days, t, crew):
        if not (isinstance(days, (list, tuple)) and len(days) == 2):
            return None
        a, b = int(days[0]), int(days[1])
        if not (0 <= a <= b < DAYS) or b - a + 1 != self.dur(t, crew):
            return None
        return [a, b]

    def _cap(self, crew):
        return self.crews[crew]["hours_per_week"] / DAYS

    def _held(self, ignore=None):
        """(task, crew, days) for committed work and for drafts / agreed handoffs still waiting on signatures:
        an open thread holds its slot until it commits, is rejected, goes stale or the week closes."""
        out = [(t, t["trade"], t["days"]) for t in self.tasks.values()
               if t["status"] == "committed" and t["id"] != ignore]
        out += [(self.tasks[th["task"]], th["to"], th["days"]) for th in self.threads.values()
                if th["status"] in ("open", "accepted") and th["task"] != ignore]
        return out

    def _load(self, crew, extra=None, ignore=None, committed_only=False):
        load = [0.0] * DAYS
        if committed_only:
            items = [(t, t["days"]) for t in self.tasks.values()
                     if t["status"] == "committed" and t["trade"] == crew and t["id"] != ignore]
        else:
            items = [(t, d) for t, c, d in self._held(ignore) if c == crew]
        if extra:
            items.append(extra)
        for t, days in items:
            per = t["est_hours"] / (days[1] - days[0] + 1)
            for d in range(days[0], days[1] + 1):
                load[d] += per
        return [round(x, 2) for x in load]

    def _delay(self, zone, day):
        b = self.traffic["bridges"].get(zone)
        return b["delay_vh"] * self.traffic["days"][day]["factor"] if b else 0.0

    def cost(self, zone, days):
        """Vehicle-hours of delay a closure of zone on these days adds (0 without a traffic layer)."""
        if not self.traffic:
            return 0.0
        return sum(self._delay(zone, d) for d in range(days[0], days[1] + 1))

    def _traffic_conflicts(self, t, days, held):
        out, tb = [], self.traffic["bridges"]
        z = t["zone"]
        span = range(days[0], days[1] + 1)
        urgent = t["category"] == "Emergency"  # safety work is exempt from the moratorium and the budget
        for d in span:
            day = self.traffic["days"][d]
            if day["moratorium"] and not urgent:
                why = day["holiday"] or f"travel day before {day['travel_day_before']}"
                out.append({"rule": "holiday_moratorium", "explain": f"no lane closures on {day['date']} ({why})"})
                break
        for inc in self.incidents:
            if any(d in span for d in inc["days"]) and z in inc["affects"]:
                out.append({"rule": "incident_on_detour", "explain": f"{inc['id']} on days {inc['days']} "
                            f"({inc['note']}) blocks the detour for {z}", "with": inc["id"]})
                break
        mine = tb.get(z, {})
        for o, c, od in held:
            oz = o["zone"]
            if oz == z or od[1] < days[0] or days[1] < od[0]:
                continue
            if oz in mine.get("on_detour", []) or z in tb.get(oz, {}).get("on_detour", []):
                out.append({"rule": "detour_conflict", "explain": f"{z} and {oz} are on each other's alternate "
                            f"route; {c} has {oz} closed on days {od} ({o['id']})", "with": o["id"]})
                break
        dist = mine.get("district")
        budget = self.traffic["budget_vh_per_day"].get(dist)
        if budget and not urgent:
            for d in span:
                zones = {o["zone"] for o, c, od in held if od[0] <= d <= od[1]
                         and tb.get(o["zone"], {}).get("district") == dist}
                if z in zones:
                    continue  # the bridge is already closed that day: no extra delay
                total = sum(self._delay(x, d) for x in zones) + self._delay(z, d)
                if total > budget:
                    out.append({"rule": "traffic_budget", "explain": f"{dist} closures on day {d} would add "
                                f"{total:,.0f} vehicle-hours of delay; the daily budget is {budget:,}"})
                    break
        return out

    def _check(self, task_id, crew, days, ignore=None):
        t = self.tasks[task_id]
        out = []
        if self.traffic:
            out += self._traffic_conflicts(t, days, [h for h in self._held(ignore=ignore or task_id)
                                                     if h[0]["id"] != task_id])
        if crew not in t["allowed_trades"]:
            rule = "winter_restriction" if t.get("why", {}).get("winter_blocked") else "skill_match"
            out.append({"rule": rule, "explain": f"{crew} may not do {t['label']}; allowed: {t['allowed_trades']}"})
        for o, c, od in self._held(ignore=ignore or task_id):
            if o["id"] != task_id and o["zone"] == t["zone"] and c != crew and not (od[1] < days[0] or days[1] < od[0]):
                out.append({"rule": "zone_exclusive", "explain": f"{c} holds {t['zone']} on days {od} ({o['id']})",
                            "with": o["id"]})
                break
        load = self._load(crew, extra=(t, days), ignore=ignore or task_id)
        over = [d for d in range(days[0], days[1] + 1) if load[d] > self._cap(crew) + 1e-9]
        if over:
            out.append({"rule": "crew_limit", "explain": f"{crew} would plan {max(load[d] for d in over):.0f} h on "
                                                         f"day {over[0]}; its limit is {self._cap(crew):.0f} h/day"})
        for p in t["predecessors"]:
            pt = self.tasks.get(p)
            if pt is None:
                continue
            if pt["status"] != "committed" or pt["days"][1] >= days[0]:
                out.append({"rule": "precedence", "explain": f"{p} (emergency shoring) must finish first"})
        return out

    def _windows(self, t, crew):
        """Feasible [first, last] windows for crew, least added traffic delay first."""
        n = self.dur(t, crew)
        ok = [[d, d + n - 1] for d in range(DAYS - n + 1) if not self._check(t["id"], crew, [d, d + n - 1])]
        return sorted(ok, key=lambda w: (self.cost(t["zone"], w), w[0]))

    def _alternatives(self, t, author):
        alts = []
        if author in t["allowed_trades"]:
            w = self._windows(t, author)
            if w:
                alts.append({"type": "move", "days": w[0], "delay_vh": round(self.cost(t["zone"], w[0]))})
        if not alts:
            for crew in t["allowed_trades"]:
                if crew == author:
                    continue
                w = self._windows(t, crew)
                if w:
                    alts.append({"type": "handoff", "to_trade": crew, "days": w[0],
                                 "delay_vh": round(self.cost(t["zone"], w[0])),
                                 "why": f"{crew} is allowed and has hours on days {w[0]}"})
                    break
        return alts

    def _required(self, t, to, author):
        req = {author, to}
        why = t.get("why", {})
        if t["category"] in ("Emergency", "Repair") or why.get("bridge_condition") == "P" or why.get("posted_or_closed"):
            req.add("engineer")
        if self.traffic:
            b = self.traffic["bridges"].get(t["zone"])
            if b and b["delay_vh"] >= self.traffic["signoff_vh"]:
                req.add("traffic")
        return sorted(req)

    def _open(self, kind, author, task, to, days, note=""):
        tid = f"T{len(self.threads) + 1}"
        t = self.tasks[task]
        th = {"id": tid, "kind": kind, "author": author, "task": task, "to": to, "days": days, "note": note,
              "status": "open", "required": self._required(t, to, author), "signatures": [],
              "parties": sorted({author, to})}
        self.threads[tid] = th
        status = "drafted" if kind == "place" else "thread_open"
        return {"ok": True, "status": status, "thread": tid, "waiting_for": self._waiting(th),
                "required": th["required"]}

    def _waiting(self, th):
        return [s for s in th["required"] if s not in th["signatures"]]

    def _apply(self, th):
        t = self.tasks[th["task"]]
        t["trade"], t["days"], t["status"] = th["to"], th["days"], "committed"
        t["duration"] = th["days"][1] - th["days"][0] + 1
        th["status"] = "committed"
        self.version += 1
        self.commits.append({"thread": th["id"], "task": t["id"], "required": list(th["required"]),
                             "signatures": list(th["signatures"]), "version": self.version})

    def _thread_view(self, th):
        return {k: th[k] for k in ("id", "kind", "author", "task", "to", "days", "status", "required", "signatures",
                                   "parties", "note")}
