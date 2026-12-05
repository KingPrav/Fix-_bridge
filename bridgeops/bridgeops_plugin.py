"""Town roles and a validator that play one week of MassDOT bridge maintenance through a local referee.

Same shape as nandatown/examples/simops, with the referee served in-process from board.json (built from the
grokathon bridges data by build_board.py) instead of the hosted SimOps.

Roles
  bridge-desk      Publishes capability construction.bridge.referee. Forwards each crew's call to the referee with the
                   seat token that came with the call, records every answer as a Town event, closes the week at
                   close_at and records the referee's report and audit at audit_at. trust_sender: true picks the
                   token by sender name instead (the negative control).
  bridge-crew      One maintenance crew. Finds the desk, reads the board and its brief, places its own work in
                   priority order, follows the referee's alternative (another day, or a handoff to a crew that is
                   allowed and has hours), answers handoffs it is offered, and signs what was agreed.
  bridge-engineer  The District Bridge Engineer seat: the human sign-off. Signs Emergency / Repair work and work on
                   Poor or posted bridges once the referee's simulation shows no violation.
  bridge-traffic   MassDOT Highway Operations Center (traffic boards only): signs closures whose detour delay is over
                   the sign-off threshold, and reports live incidents (config `incidents`), which bump committed
                   closures whose detour they block; it tells the affected crews, who re-plan.
  bridge-rogue     Sends calls as another crew with a forged sender and a guessed token.

Validator bridgeops_week: judged from recorded events alone. seat_token and brief are private (redact_fields).
"""
from __future__ import annotations

import importlib.util
import json
import os
import sys
from typing import Any

from nandatown.records import StageResult
from nandatown.sim.agents import SimAgent, role
from nandatown.sim.validators import Trace, _check, _missing, validator

HERE = os.path.dirname(os.path.abspath(__file__))
REFEREE = "construction.bridge.referee"
WRITES = ("propose", "request_handoff", "accept_handoff", "reject_handoff", "commit_week")


def _referee_module():
    if "bridge_referee" in sys.modules:
        return sys.modules["bridge_referee"]
    spec = importlib.util.spec_from_file_location("bridge_referee", os.path.join(HERE, "bridge_referee.py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules["bridge_referee"] = module
    spec.loader.exec_module(module)
    return module


ref = _referee_module()
SITES: dict[str, "Site"] = {}


class Site:
    """The construction manager's side of one Lab run: the referee, its seat tokens, and who holds which seat."""

    def __init__(self, engine):
        desk = next(a for a in engine.spec.agents if a.role == "bridge-desk")
        path = desk.config.get("board", "board.json")
        path = path if os.path.isabs(path) else os.path.join(HERE, path)
        with open(path) as f:
            board = json.load(f)
        self.referee = ref.BridgeReferee(board)
        self.escalated: set[str] = set()  # emergency task ids already put in front of the engineer
        self.seat_by_agent = {}
        for a in engine.spec.agents:
            if a.role == "bridge-crew":
                self.seat_by_agent[a.name] = a.config.get("crew", a.name)
            elif a.role == "bridge-engineer":
                self.seat_by_agent[a.name] = "engineer"
            elif a.role == "bridge-traffic":
                self.seat_by_agent[a.name] = "traffic"

    def token_for_agent(self, name: str) -> str | None:
        seat = self.seat_by_agent.get(name)
        return self.referee.tokens.get(seat) if seat else None


def _site(api) -> Site:
    engine = api._engine
    if engine.run_id not in SITES:
        SITES[engine.run_id] = Site(engine)
    return SITES[engine.run_id]


def summary(tool, r):
    out = {"ok": bool(r.get("ok")), "status": r.get("status"), "board_version": r.get("board_version")}
    for k in ("reason", "thread", "signatures", "waiting_for", "required"):
        if r.get(k) is not None:
            out[k] = r[k]
    if r.get("conflicts"):
        out["rules"] = sorted({c.get("rule") for c in r["conflicts"]})
    if r.get("alternatives") is not None:
        out["alternatives"] = [a.get("type") for a in r["alternatives"]]
    if tool == "my_brief" and r.get("ok"):
        out["brief_of"] = r.get("trade")
    if tool == "simulate_plan" and r.get("ok"):
        out["hard_violations"] = r.get("hard_violations")
    if not r.get("ok") and r.get("explain"):
        out["explain"] = str(r["explain"])[:240]
    return out


# -- the desk -----------------------------------------------------------------------------------------


@role("bridge-desk")
class BridgeDesk(SimAgent):
    def on_start(self):
        self.site = _site(self.api)
        r = self.site.referee
        self.api.observe("bridge_week_opened", self.name, {"week": r.week, "tasks": len(r.tasks),
                                                           "crews": list(r.crews), "seats": r.seats})
        self.api.register([REFEREE], {"service": "BridgeOps referee", "week": r.week,
                                      "tools": ["get_board", "my_brief", "propose", "request_handoff",
                                                "accept_handoff", "reject_handoff", "simulate_plan", "commit_week"],
                                      "auth": "seat token per crew"})
        self.api.later(self.config.get("close_at", 40.0), self.close)
        self.api.later(self.config.get("audit_at", 45.0), self.audit)

    def on_message(self, msg):
        if msg["kind"].startswith("call."):
            return self.forward(msg)
        super().on_message(msg)

    def forward(self, msg):
        body = msg["body"]
        tool, args = body.get("tool", ""), dict(body.get("args") or {})
        if self.config.get("trust_sender"):
            token = self.site.token_for_agent(msg["sender"])  # the control: seat taken from the sender name
        else:
            token = body.get("seat_token")
        result = self.site.referee.call(token, tool, args)
        self.api.observe("bridge_call", msg["message_id"], {"from": msg["sender"], "call_id": body.get("call_id"),
                                                             "tool": tool, "args": args, **summary(tool, result)})
        self.api.reply(msg, "bridge_result", {"call_id": body.get("call_id"), "tool": tool, "result": result})

    def close(self):
        r = self.site.referee.close_week()
        self.api.observe("week_closed", self.name, {"expired": r["expired"]})
        # sweep: an emergency that no crew placed or escalated (e.g. its crew went silent) goes to the engineer now
        engineer = next((a for a, s in self.site.seat_by_agent.items() if s == "engineer"), None)
        for t in self.site.referee.tasks.values():
            if t["category"] != "Emergency" or t["status"] == "committed" or t["id"] in self.site.escalated:
                continue
            self.site.escalated.add(t["id"])
            self.api.observe("emergency_escalated", t["id"], {"crew": t["trade"], "by": "desk at close",
                                                              "rules": ["not_placed_by_close"], "label": t["label"]})
            if engineer:
                self.api.send(engineer, "escalation", {"task": t["id"], "label": t["label"],
                                                       "rules": ["not_placed_by_close"], "est_hours": t["est_hours"]})

    def audit(self):
        rep = self.site.referee.report()
        v = self.site.referee.verify()
        self.api.observe("week_report", self.name, {
            "board_version": rep["board_version"], "commits": rep["commits"], "placed": len(rep["placed"]),
            "backlog": len(rep["backlog"]), "backlog_top10": rep["backlog"][:10], "emergencies": rep["emergencies"],
            "hours_placed": rep["hours_placed"], "capacity": rep["capacity"], "traffic": rep.get("traffic")})
        self.api.observe("referee_verified", self.name, v)
        tasks = self.site.referee.tasks
        self.api.observe("week_schedule", self.name, {
            "days": self.site.referee.day_names,
            "placed": [{"id": i, "crew": p["trade"], "bridge": p["zone"], "days": p["days"],
                        "label": tasks[i]["label"], "category": tasks[i]["category"],
                        "priority": tasks[i]["priority"], "why": tasks[i]["why"]} for i, p in rep["placed"].items()],
            "backlog": [{**b, "label": tasks[b["id"]]["label"], "why": tasks[b["id"]]["why"]} for b in rep["backlog"]]})


# -- a crew -------------------------------------------------------------------------------------------


class Turns(SimAgent):
    """Turn machinery shared by crews and the engineer: each referee call is a Town message to the desk, and the
    generator resumes on the reply."""

    def setup(self, seat):
        self.seat = seat
        self.token = _site(self.api).referee.tokens[seat]  # handed over out of band, like an invite
        self.desk = None
        self.calls = 0
        self.waiting, self.turn, self.again = None, None, False
        self.api.later(self.config.get("start_after", 0.2), self.find_desk)

    def find_desk(self):
        cards = self.api.lookup(REFEREE)
        if not cards:
            self.api.observe("referee_missing", self.name, {"capability": REFEREE})
            return
        self.desk = cards[0]["name"]
        self.api.observe("referee_found", self.desk, {"capability": REFEREE, "seat": self.seat})
        self.wake()

    def wake(self, *_):
        if self.desk is None:
            return
        if self.turn is not None:
            self.again = True
            return
        self.turn = self.play()
        self._advance(None)

    def _advance(self, result):
        while True:
            try:
                step = self.turn.send(result)
            except StopIteration:
                self.turn = None
                if self.again:
                    self.again = False
                    self.wake()
                return
            if step[0] == "tell":
                _, to, kind, body = step
                if to:
                    self.api.send(to, kind, body)
                result = None
                continue
            _, tool, args = step
            self.calls += 1
            self.waiting = f"{self.seat}-{self.calls}"
            self.api.send(self.desk, f"call.{tool}", {"call_id": self.waiting, "tool": tool, "args": args,
                                                       "seat_token": self.token})
            return

    def handle_bridge_result(self, msg):
        b = msg["body"]
        if b.get("call_id") != self.waiting:
            self.api.observe("reply_ignored", msg["message_id"], {"call_id": b.get("call_id")})
            return
        self.waiting = None
        self._advance(b.get("result") or {})

    def agent_of(self, seat):
        site = _site(self.api)
        return next((a for a, s in site.seat_by_agent.items() if s == seat), None)

    def notify(self, thread, result):
        """Tell whoever still has to sign, and on commit tell every party."""
        for s in result.get("waiting_for") or []:
            if s != self.seat:
                kind = "signoff_request" if s == "engineer" else "sign_request"
                yield ("tell", self.agent_of(s), kind, {"thread": thread})
        if result.get("status") == "committed":
            for s in result.get("signatures") or []:
                if s != self.seat:
                    yield ("tell", self.agent_of(s), "committed", {"thread": thread})

    handle_sign_request = wake
    handle_committed = lambda self, msg: None  # noqa: E731


@role("bridge-crew")
class BridgeCrew(Turns):
    def on_start(self):
        self.crew = self.config.get("crew", self.name)
        self.api.register([f"construction.crew.{self.crew}"], {"crew": self.crew})
        self.brief = None
        self.answered: set[str] = set()
        self.escalated: set[str] = set()
        self.tried: dict[str, int] = {}
        self.replanned: set[tuple] = set()
        self.setup(self.crew)

    handle_handoff_offer = Turns.wake
    handle_handoff_accepted = Turns.wake
    handle_handoff_rejected = Turns.wake
    handle_incident = Turns.wake

    @staticmethod
    def best_window(t):
        """Start on the open days with the least traffic delay (the referee rechecks every rule)."""
        n = t["duration"]
        by_day = (t.get("why") or {}).get("traffic", {}).get("by_day")
        if not by_day:
            return [0, n - 1]
        wins = [[d, d + n - 1] for d in range(len(by_day) - n + 1) if None not in by_day[d:d + n]]
        if not wins:
            return [0, n - 1]
        return min(wins, key=lambda w: (sum(by_day[w[0]:w[1] + 1]), w[0]))

    def play(self):
        me = self.seat
        board = yield ("call", "get_board", {})
        if not board.get("ok"):
            return
        if self.brief is None:
            got = yield ("call", "my_brief", {})
            self.brief = got.get("brief", {}) if got.get("ok") else {}

        # 1. answer handoffs offered to me (an offer that arrives late is still answered; the referee decides)
        for th in board["threads"]:
            if th["kind"] == "handoff" and th["to"] == me and th["status"] in ("open", "expired") \
                    and th["id"] not in self.answered:
                self.answered.add(th["id"])
                sim = yield ("call", "simulate_plan", {"thread": th["id"]})
                if sim.get("hard_violations") == 0:
                    r = yield ("call", "accept_handoff", {"thread": th["id"]})
                    if not r.get("ok"):
                        self.api.observe("handoff_not_taken", th["id"], {"crew": me, "reason": r.get("reason")})
                    if r.get("ok"):
                        yield ("tell", self.agent_of(th["author"]), "handoff_accepted", {"thread": th["id"]})
                else:
                    yield ("call", "reject_handoff", {"thread": th["id"], "reason": "no hours that day"})
                    yield ("tell", self.agent_of(th["author"]), "handoff_rejected", {"thread": th["id"]})

        # 2. sign what I am a party to and have agreed
        board = yield ("call", "get_board", {})
        if not board.get("ok") or board.get("closed"):
            return
        for th in board["threads"]:
            ready = th["status"] == "accepted" or (th["kind"] == "place" and th["status"] == "open")
            if ready and me in th["required"] and me not in th["signatures"]:
                r = yield ("call", "commit_week", {"thread": th["id"]})
                if r.get("ok"):
                    yield from self.notify(th["id"], r)

        # 3. place my own unscheduled work, highest priority first
        live = {th["task"] for th in board["threads"] if th["status"] in ("open", "accepted")}
        dead_ends = 0
        for t in board["tasks"]:
            if t["trade"] != me or t["status"] != "unscheduled" or t["id"] in live:
                continue
            if t.get("bumped") and (t["id"], t["bumped"]) not in self.replanned:
                # a live incident took this closure's slot: plan it again from scratch
                self.replanned.add((t["id"], t["bumped"]))
                self.tried[t["id"]] = 0
                self.escalated.discard(t["id"])
                self.api.observe("replanning", t["id"], {"crew": me, "incident": t["bumped"]})
            urgent = t["category"] == "Emergency"
            if urgent and t["id"] in self.escalated:
                continue
            if urgent and self.tried.get(t["id"], 0) >= 2:
                # tried twice and still not placed: the engineer decides, never a silent drop
                yield from self.escalate(t, ["not_placed_after_retries"])
                continue
            if self.tried.get(t["id"], 0) >= 2 or (not urgent and dead_ends >= self.config.get("give_up_after", 4)):
                continue
            self.tried[t["id"]] = self.tried.get(t["id"], 0) + 1
            r = yield ("call", "propose", {"task": t["id"], "days": self.best_window(t)})
            if r.get("status") == "conflict":
                alt = (r.get("alternatives") or [None])[0]
                if alt and alt["type"] == "move":
                    r = yield ("call", "propose", {"task": t["id"], "days": alt["days"]})
                elif alt and alt["type"] == "handoff":
                    r = yield ("call", "request_handoff", {"task": t["id"], "to_trade": alt["to_trade"],
                                                           "days": alt["days"], "note": alt.get("why", "")})
                    if r.get("status") == "thread_open":
                        yield ("tell", self.agent_of(alt["to_trade"]), "handoff_offer", {"thread": r["thread"]})
                    continue
                else:
                    rules = sorted({c["rule"] for c in r.get("conflicts", [])})
                    if urgent:
                        yield from self.escalate(t, rules)
                    else:
                        dead_ends += 1
                        self.api.observe("work_deferred", t["id"], {"crew": me, "rules": rules,
                                                                    "priority": t["priority"]})
                    continue
            if r.get("status") == "drafted":
                c = yield ("call", "commit_week", {"thread": r["thread"]})
                if c.get("ok"):
                    yield from self.notify(r["thread"], c)

    def escalate(self, t, rules):
        """Never drop emergency work silently: put it in front of the engineer, once."""
        self.escalated.add(t["id"])
        _site(self.api).escalated.add(t["id"])
        self.api.observe("emergency_escalated", t["id"], {"crew": self.seat, "rules": rules,
                                                          "label": t["label"], "why": t["why"]})
        yield ("tell", self.agent_of("engineer"), "escalation",
               {"task": t["id"], "label": t["label"], "rules": rules, "est_hours": t["est_hours"]})


@role("bridge-engineer")
class BridgeEngineer(Turns):
    """The human sign-off seat. In a real deployment this is a person at a review screen; here it applies the
    engineer's rule: sign only what the referee simulates as violation-free, and record why."""

    def on_start(self):
        self.api.register(["construction.bridge.engineer"], {"district": self.config.get("district", "all")})
        self.held: set[tuple] = set()
        self.setup("engineer")

    handle_signoff_request = Turns.wake

    def handle_escalation(self, msg):
        b = msg["body"]
        self.api.observe("escalation_decision", b["task"], {
            "from": msg["sender"], "label": b.get("label"), "blocked_by": b.get("rules"),
            "est_hours": b.get("est_hours"),
            "decision": self.config.get("escalation_action",
                                        "authorize extra on-call contract hours / overtime; keep closure in place")})

    def play(self):
        board = yield ("call", "get_board", {})
        if not board.get("ok") or board.get("closed"):
            return
        tasks = {t["id"]: t for t in board["tasks"]}
        for th in board["threads"]:
            ready = th["status"] == "accepted" or (th["kind"] == "place" and th["status"] == "open")
            if not ready or "engineer" not in th["required"] or "engineer" in th["signatures"]:
                continue
            others = [s for s in th["required"] if s != "engineer"]
            if not set(others) <= set(th["signatures"]):
                continue  # crews sign first, the engineer last
            if (th["id"], len(board["threads"])) in self.held:
                continue
            sim = yield ("call", "simulate_plan", {"thread": th["id"]})
            if sim.get("hard_violations"):
                self.held.add((th["id"], len(board["threads"])))
            t = tasks.get(th["task"], {})
            self.api.observe("engineer_review", th["id"], {"task": th["task"], "why": t.get("why"),
                                                           "hard_violations": sim.get("hard_violations"),
                                                           "decision": "sign" if sim.get("hard_violations") == 0
                                                           else "hold"})
            if sim.get("hard_violations") == 0:
                r = yield ("call", "commit_week", {"thread": th["id"]})
                if r.get("ok"):
                    yield from self.notify(th["id"], r)


@role("bridge-traffic")
class HighwayOps(Turns):
    """MassDOT Highway Operations Center seat: signs high-delay closures and reports live incidents."""

    def on_start(self):
        self.api.register(["construction.traffic.ops"], {"district": "all"})
        self.held: set[tuple] = set()
        self.pending: list[dict] = []
        self.setup("traffic")
        incs = list(self.config.get("incidents", []))
        f = self.config.get("incidents_file")
        if f:  # live: closures / roadworks fetched from TomTom by live_traffic.py, known before the week starts
            path = f if os.path.isabs(f) else os.path.join(HERE, f)
            if os.path.exists(path):
                live = json.load(open(path))
                keep = set(live.get("for_planning_week", []))
                incs += [{"at": self.config.get("live_at", 0.1), "days": i["active_week_days"], "path": i["path"],
                          "radius_m": self.config.get("live_radius_m", 60), "source": "TomTom live",
                          "note": f"{i['category']}: {i['description']} {i.get('from') or ''} -> {i.get('to') or ''}"}
                         for i in live["incidents"] if i["id"] in keep]
            else:
                self.api.observe("live_feed_missing", self.name, {"file": f})
        for inc in incs:
            self.api.later(float(inc["at"]), lambda inc=inc: self.report(inc))

    def report(self, inc):
        self.pending.append(inc)
        self.wake()

    def play(self):
        board = yield ("call", "get_board", {})
        if not board.get("ok") or board.get("closed"):
            return
        while self.pending:
            inc = self.pending.pop(0)
            r = yield ("call", "report_incident", {k: inc[k] for k in ("day", "days", "lat", "lon", "path",
                                                                       "radius_m", "note", "source") if k in inc})
            path = inc.get("path") or [[inc.get("lat"), inc.get("lon")]]
            self.api.observe("incident_reported", r.get("incident") or "?", {
                "ok": r.get("ok"), "days": r.get("days"), "note": inc.get("note"), "source": inc.get("source", ""),
                "lat": path[len(path) // 2][0], "lon": path[len(path) // 2][1], "path": path,
                "radius_m": inc.get("radius_m", 150), "affects": r.get("affects"), "bumped": r.get("bumped")})
            for b in r.get("bumped") or []:
                yield ("tell", self.agent_of(b["crew"]), "incident", {"incident": r["incident"], "task": b["task"]})
            board = yield ("call", "get_board", {})
        tasks = {t["id"]: t for t in board["tasks"]}
        for th in board["threads"]:
            ready = th["status"] == "accepted" or (th["kind"] == "place" and th["status"] == "open")
            if not ready or "traffic" not in th["required"] or "traffic" in th["signatures"]:
                continue
            crews = [s for s in th["required"] if s not in ("engineer", "traffic")]
            if not set(crews) <= set(th["signatures"]) or (th["id"], len(board["threads"])) in self.held:
                continue
            sim = yield ("call", "simulate_plan", {"thread": th["id"]})
            if sim.get("hard_violations"):
                self.held.add((th["id"], len(board["threads"])))
            tr = (tasks.get(th["task"], {}).get("why") or {}).get("traffic", {})
            self.api.observe("traffic_review", th["id"], {"task": th["task"], "days": th["days"],
                                                          "delay_vh_day": tr.get("delay_vh_day"),
                                                          "work_window": tr.get("work_window"),
                                                          "decision": "sign" if sim.get("hard_violations") == 0
                                                          else "hold"})
            if sim.get("hard_violations") == 0:
                r = yield ("call", "commit_week", {"thread": th["id"]})
                if r.get("ok"):
                    yield from self.notify(th["id"], r)


@role("bridge-rogue")
class BridgeRogue(SimAgent):
    """Speaks for another crew. It can forge a Town sender name; it cannot forge a seat token."""

    def on_start(self):
        self.victim = self.config.get("impersonate", "d6-brg1")
        self.sent = 0
        if self.config.get("forge_card", True):
            self.api.register(["construction.crew.forged"], {"crew": self.victim}, forge_key_of=self.victim)
        self.api.later(self.config.get("at", 3.0), self.strike)

    def _forged(self, desk, tool, args):
        engine = self.api._engine
        self.sent += 1
        body = {"call_id": f"rogue-{self.sent}", "tool": tool, "args": args,
                "seat_token": self.config.get("guess_token", "sk-bridge-guess")}
        envelope = engine.layers["communication"].envelope(self.victim, desk, f"call.{tool}", body)
        engine.layers["identity"].create(self.name)
        envelope["signature"] = engine.layers["auth"].sign_as(self.name, envelope["body"])
        engine.record_intent(self.name, "send_as", {"as": self.victim, "to": desk, "kind": envelope["kind"]})
        self.api.observe("forged_message", envelope["message_id"], {"as": self.victim, "tool": tool, "args": args})
        engine.layers["transport"].send(self.victim, desk, envelope)

    def strike(self):
        """Place one of the victim's tasks on a day of the rogue's choosing, then sign as the victim on every thread
        id it can guess: its own draft, and any real thread still waiting for the victim's signature."""
        cards = self.api.lookup(REFEREE)
        if not cards:
            return
        desk = cards[0]["name"]
        move = self.config.get("move")
        if move:
            self._forged(desk, "propose", move)
        lo, hi = self.config.get("guess_threads", [1, 120])
        for i in range(lo, hi + 1):
            self.api.later(0.2 + 0.01 * (i - lo), lambda t=f"T{i}": self._forged(desk, "commit_week", {"thread": t}))


# -- the validator ------------------------------------------------------------------------------------


@validator("bridgeops_week")
def bridgeops_week(spec, trace: Trace) -> list[StageResult]:
    stages = []
    desks = [a.name for a in spec.agents if a.role == "bridge-desk"]
    seats = [a.name for a in spec.agents if a.role in ("bridge-crew", "bridge-engineer", "bridge-traffic")]
    engineers = [a.name for a in spec.agents if a.role == "bridge-engineer"]
    rogues = [a.name for a in spec.agents if a.role == "bridge-rogue"]
    calls = trace.find("bridge_call")
    report = trace.find("week_report")
    audit = trace.find("referee_verified")
    closed = trace.find("week_closed")

    card = [e for e in trace.find("card_registered", verified=True) if e.subject in desks
            and REFEREE in e.detail.get("capabilities", [])]
    found = [e for e in trace.find("referee_found") if e.subject in desks and e.observer in seats]
    who = {e.observer for e in found}
    stages.append(_check("referee_discovered", bool(card) and who == set(seats), [e.event_id for e in card + found],
                         f"every crew and the engineer must find the desk's verified card; found by {sorted(who)}"))

    briefs = [e for e in calls if e.detail.get("tool") == "my_brief" and e.detail.get("ok")]
    seat_of = {a.name: a.config.get("crew", a.name) for a in spec.agents if a.role == "bridge-crew"}
    wrong = [e for e in briefs if e.detail.get("brief_of") != seat_of.get(e.detail.get("from"))]
    stages.append(_check("briefs_private", not wrong, [e.event_id for e in (wrong or briefs)],
                         "a crew's brief went to someone else", f"{len(briefs)} briefs, each to its own crew; redacted"))

    v = audit[-1].detail if audit else {}
    inv = v.get("invariants") or {}
    refused = [e for e in calls if e.detail.get("tool") in WRITES and not e.detail.get("ok")]
    unnamed = [e for e in refused if not (e.detail.get("rules") or e.detail.get("reason"))]
    rules_seen = sorted({r for e in refused for r in (e.detail.get("rules") or [e.detail.get("reason")])})
    if not audit:
        stages.append(_missing("rules_enforced", "no referee audit was recorded"))
    else:
        ok = not unnamed and all(inv.get(k) for k in ("I1", "I3", "I4"))
        stages.append(_check("rules_enforced", ok, [e.event_id for e in refused[:50]] + [audit[-1].event_id],
                             f"{len(unnamed)} refusals named no rule; invariants {inv}",
                             f"{len(refused)} refused moves, each with a reason {rules_seen}; I1/I3/I4 hold"))

    required: dict[str, set] = {}
    for e in calls:
        if e.detail.get("ok") and e.detail.get("required") and e.detail.get("thread"):
            required.setdefault(e.detail["thread"], set(e.detail["required"]))
    commits = [e for e in calls if e.detail.get("status") == "committed"]
    unsigned = [e for e in commits if not required.get(e.detail.get("thread"), {None})
                <= set(e.detail.get("signatures") or [])]
    if not commits:
        stages.append(StageResult(name="signed_by_all", status="not_tested", note="nothing was committed"))
    else:
        stages.append(_check("signed_by_all", not unsigned, [e.event_id for e in (unsigned or commits)][:50],
                             f"{len(unsigned)} commits miss a required signature",
                             f"{len(commits)} commits, each signed by every required party"))

    needs_eng = [e for e in commits if "engineer" in required.get(e.detail.get("thread"), set())]
    eng_signs = {e.detail.get("thread") for e in calls if e.detail.get("tool") == "commit_week"
                 and e.detail.get("ok") and e.detail.get("from") in engineers}
    reviews = trace.find("engineer_review")
    missing_eng = [e for e in needs_eng if e.detail.get("thread") not in eng_signs]
    if not needs_eng:
        stages.append(StageResult(name="engineer_signed", status="not_tested", note="no commit needed the engineer"))
    else:
        stages.append(_check("engineer_signed", not missing_eng, [e.event_id for e in (missing_eng or needs_eng)][:50],
                             f"{len(missing_eng)} commits needing the engineer lack the engineer's own signature",
                             f"{len(needs_eng)} commits needed the engineer; each signed by the engineer seat after "
                             f"{len(reviews)} recorded reviews"))

    per: dict[str, int] = {}
    for e in commits:
        per[e.detail.get("thread")] = per.get(e.detail.get("thread"), 0) + 1
    twice = [t for t, n in per.items() if n > 1]
    dup_ids = {e.subject for e in trace.find("message_duplicated") if str(e.detail.get("kind", "")).startswith("call.")}
    repeats = [e for e in calls if e.subject in dup_ids]
    second = [e for i, e in enumerate(repeats) if e.subject in {x.subject for x in repeats[:i]}]
    harmful = [e for e in second if e.detail.get("tool") in WRITES and e.detail.get("ok")]
    if not commits and not second:
        stages.append(StageResult(name="applied_once", status="not_tested", note="nothing committed or repeated"))
    else:
        stages.append(_check("applied_once", not twice and not harmful, [e.event_id for e in (second + commits)][:50],
                             f"threads committed twice {twice}; harmful repeats {[e.event_id for e in harmful]}",
                             f"{len(commits)} commits, {len(second)} repeated deliveries, none applied twice"))

    if not rogues:
        stages.append(StageResult(name="forged_seat_refused", status="not_tested", note="no rogue in this run"))
    else:
        forged = {e.subject for e in trace.find("forged_message") if e.observer in rogues}
        through = [e for e in calls if e.subject in forged]
        landed = [e for e in through if e.detail.get("tool") in WRITES and e.detail.get("ok")]
        bounced = [e for e in trace.find("delivery_failed") if e.subject in forged]
        ev = [e.event_id for e in (landed or through or bounced)]
        stages.append(_check("forged_seat_refused", bool(forged) and not landed, ev,
                             f"{len(landed)} forged calls changed the referee's state",
                             f"{len(forged)} forged calls: {len(bounced)} stopped by Town auth, "
                             f"{len(through)} reached the referee and were refused"))

    if not closed:
        stages.append(_missing("stale_calls_refused", "the week was never closed"))
    else:
        at = trace.index(closed[0])
        late = [e for e in calls if trace.index(e) > at and e.detail.get("tool") in WRITES]
        if not late:
            stages.append(StageResult(name="stale_calls_refused", status="not_tested",
                                      note="no write arrived after the week closed"))
        else:
            taken = [e for e in late if e.detail.get("ok")]
            stages.append(_check("stale_calls_refused", not taken, [e.event_id for e in (taken or late)],
                                 f"{len(taken)} writes accepted after close", f"{len(late)} late writes, all refused"))

    if not report:
        stages.append(_missing("emergencies_handled", "no week report was recorded"))
        stages.append(_missing("capacity_respected", "no week report was recorded"))
    else:
        rep = report[-1].detail
        em = rep.get("emergencies") or {}
        left = sorted(t for t, s in em.items() if s != "committed")
        esc = {e.subject: e for e in trace.find("emergency_escalated")}
        acked = {e.subject: e for e in trace.find("escalation_decision") if e.observer in engineers}
        dropped = [t for t in left if t not in esc or t not in acked]
        ev = [report[-1].event_id] + [esc[t].event_id for t in left if t in esc] + \
             [acked[t].event_id for t in left if t in acked]
        stages.append(_check("emergencies_handled", not dropped, ev,
                             f"emergency work neither placed nor escalated to the engineer: {dropped}",
                             f"{len(em) - len(left)} of {len(em)} emergency work orders placed and signed; "
                             f"{len(left)} over crew capacity escalated to the engineer with a recorded decision"))
        over = {c: h for c, h in (rep.get("hours_placed") or {}).items() if h > (rep.get("capacity") or {}).get(c, 0)}
        stages.append(_check("capacity_respected", not over and bool(inv.get("I2")), [report[-1].event_id],
                             f"crews over weekly hours: {over}",
                             f"every crew within its hours; {rep.get('placed')} tasks placed, "
                             f"{rep.get('backlog')} left in a ranked backlog"))

    tr = (report[-1].detail.get("traffic") if report else None)
    if tr is None:
        stages.append(StageResult(name="traffic_respected", status="not_tested", note="board has no traffic layer"))
    else:
        traffic_refused = sorted({r for e in refused for r in (e.detail.get("rules") or [])
                                  if r in ("holiday_moratorium", "detour_conflict", "traffic_budget",
                                           "incident_on_detour")})
        stages.append(_check("traffic_respected", bool(inv.get("I7")), [report[-1].event_id, audit[-1].event_id]
                             if audit else [report[-1].event_id],
                             "a placed closure breaks a traffic rule (I7)",
                             f"no closure on moratorium days {tr['moratorium_days']}, none on another's detour, "
                             f"delay by day {tr['delay_vh_by_day']} vh, budget {tr['budget_vh_per_day']}/day (emergencies exempt); "
                             f"refusals named {traffic_refused}"))
        bumped = tr.get("bumped") or []
        if not bumped:
            stages.append(StageResult(name="incidents_replanned", status="not_tested",
                                      note=f"{len(tr.get('incidents') or [])} incidents, no committed work bumped"))
        else:
            rep_ev = {e.subject: e for e in trace.find("replanning")}
            missed = [b["task"] for b in bumped if b["task"] not in rep_ev]
            again = tr.get("bumped_replaced") or []
            stages.append(_check("incidents_replanned", not missed,
                                 [rep_ev[b["task"]].event_id for b in bumped if b["task"] in rep_ev][:8],
                                 f"bumped closures no crew re-planned: {missed}",
                                 f"{len(bumped)} closures bumped by {len(tr['incidents'])} incident(s); every crew "
                                 f"re-planned, {len(again)} placed again on a clear day"))

    if not audit:
        stages.append(_missing("referee_verified", "no referee audit was recorded"))
    else:
        bad = sorted(k for k, ok in inv.items() if not ok)
        stages.append(_check("referee_verified", bool(v.get("ok")), [audit[-1].event_id],
                             f"referee verify failed: {bad}",
                             f"replayed {v.get('calls')} calls, {'-'.join([sorted(inv)[0], sorted(inv)[-1]]) if inv else 'I1-I6'} hold, log {str(v.get('log_digest'))[:19]}…"))
    return stages
