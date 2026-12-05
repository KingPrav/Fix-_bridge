"""Turn a BridgeOps evidence bundle into schedule.md: the signed week by crew and day, escalations, and the
ranked backlog with the reason for each priority. Inspection findings cite their report PDF and page. With the
board file it also lists findings flagged for engineer review and the ones deferred to the next cycle.
Usage: python make_schedule.py <bundle dir> [schedule.md] [board_week_*.json]"""
import json
import sys
from collections import defaultdict
from pathlib import Path

bundle = Path(sys.argv[1])
out = Path(sys.argv[2] if len(sys.argv) > 2 else "schedule.md")
ev = [json.loads(line) for line in (bundle / "events.jsonl").open()]
last = lambda k: next((e for e in reversed(ev) if e["kind"] == k), None)  # noqa: E731
sched, rep, ver = last("week_schedule")["detail"], last("week_report")["detail"], last("referee_verified")["detail"]
esc = [e for e in ev if e["kind"] == "escalation_decision"]
reviews = {e["subject"]: e["detail"] for e in ev if e["kind"] == "engineer_review"}
days = sched["days"]
board = json.loads(Path(sys.argv[3]).read_text()) if len(sys.argv) > 3 else {}


def detour(w):
    t = w.get("traffic")
    if not t:
        return ""
    mins = f", +{t['extra_min']} min" if t.get("extra_min") is not None else ""
    return f" · detour +{t['extra_km']} km{mins}, {t['work_window']}"


def source(w):
    if w.get("source") != "inspection":
        return "work order"
    return f"{w['report']} p.{w['page']} ({w['method']})"


def why(w):
    if w.get("source") == "inspection":
        head = f"{w['urgency']} / {w['severity']} finding, {w['qty']}, {w['trend']}"
    else:
        head = f"{w['category']}, open {w['days_open']} d"
    return f"{head}, bridge {w['bridge_condition']}{', posted/closed' if w['posted_or_closed'] else ''}, " \
           f"ADT {w['adt']:,}{', winter-blocked' if w.get('winter_blocked') else ''}"


L = [f"# Bridge maintenance week of {days[0]}", "",
     f"Run `{bundle.name}` · {rep['placed']} jobs placed and signed · {rep['backlog']} in the ranked backlog · "
     f"referee audit {'OK' if ver['ok'] else 'FAILED'} ({ver['calls']} calls replayed, log `{ver['log_digest'][:23]}…`)",
     "", "Work orders, inspection reports and crews are SIMULATED; bridges and their condition are real (NBI 2025). "
     "Tasks come from open work orders and from Immediate/ASAP deficiencies in the inspection-report PDFs.", "",
     "## Crew hours", "", "| Crew | Placed (h) | Capacity (h/wk) |", "|---|---|---|"]
for c, cap in rep["capacity"].items():
    L.append(f"| {c} | {rep['hours_placed'].get(c, 0)} | {cap} |")
L += ["", "## Emergencies", ""]
for t, s in rep["emergencies"].items():
    L.append(f"- `{t}`: {'placed and signed' if s == 'committed' else 'NOT placed: escalated'}")
for e in esc:
    d = e["detail"]
    L.append(f"  - escalation `{e['subject']}` ({d['label']}), blocked by {d['blocked_by']}: engineer decision: "
             f"*{d['decision']}*")
tr = rep.get("traffic")
if tr:
    L += ["", "## Traffic", "",
          f"Detour delay added by this week's closures: {tr['delay_vh_week']:,} vehicle-hours "
          f"(daily budget {tr['budget_vh_per_day']}; Emergency work exempt).", "",
          "| Day | Delay (veh-h) | Note |", "|---|---|---|"]
    tdays = board.get("traffic", {}).get("days") or [{} for _ in days]
    for i, d in enumerate(days):
        td = tdays[i] if i < len(tdays) else {}
        note = td.get("holiday") or (f"travel day before {td['travel_day_before']}" if td.get("travel_day_before")
                                     else "")
        L.append(f"| {d} | {tr['delay_vh_by_day'][i]:,} | {('no lane closures: ' + note) if note else ''} |")
    for inc in tr.get("incidents") or []:
        L.append(f"\n- Incident `{inc['id']}` on {', '.join(days[d] for d in inc['days'])}: {inc['note']}. Blocks detours of "
                 f"{', '.join(inc['affects']) or 'none'}; bumped {', '.join(b['task'] for b in tr['bumped'] if b['incident'] == inc['id']) or 'nothing'}"
                 f"; placed again: {', '.join(tr.get('bumped_replaced') or []) or 'none'}")
by = defaultdict(list)
for p in sched["placed"]:
    by[p["crew"]].append(p)
L += ["", "## Signed schedule", ""]
for crew in sorted(by):
    L += [f"### {crew}", "", "| Days | Bridge | Job | Category | Priority | Source |", "|---|---|---|---|---|---|"]
    for p in sorted(by[crew], key=lambda p: (p["days"][0], -p["priority"])):
        d0, d1 = days[p["days"][0]], days[p["days"][1]]
        L.append(f"| {d0[5:]}{'' if d0 == d1 else '–' + d1[5:]} | {p['bridge']} | {p['label'].split(' - ')[0]} | "
                 f"{p['category']} | {p['priority']} | {source(p['why'])}{detour(p['why'])} |")
    L.append("")
L += ["## Backlog (top 25 by priority)", "", "| # | Task | Job | Crew | Pri | Why | Source |",
      "|---|---|---|---|---|---|---|"]
for i, b in enumerate(sched["backlog"][:25], 1):
    L.append(f"| {i} | `{b['id']}` | {b['label']} | {b['trade']} | {b['priority']} | {why(b['why'])} | "
             f"{source(b['why'])} |")
if board.get("review_flags"):
    flags = board["review_flags"]
    old = [f for f in flags if "years old" in f["flag"]]
    L += ["", f"## For engineer review ({len(flags)})", "",
          f"- {len(old)} bridges whose latest inspection report is 2+ years old: confirm the findings still stand "
          f"before mobilizing ({', '.join(sorted(f['finding'] for f in old)[:12])}{', …' if len(old) > 12 else ''})"]
    L += [f"- `{f['finding']}`: {f['flag']} ({f['source']['file']} p.{f['source']['page']})"
          for f in flags if f not in old]
if board.get("deferred_findings"):
    d = board["deferred_findings"]
    by_u = defaultdict(int)
    for f in d:
        by_u[f["urgency"]] += 1
    L += ["", f"## Deferred to the next cycle ({len(d)} findings)", "",
          "Prioritize and Schedule findings from the current reports are not on this week's board: "
          + ", ".join(f"{n} {u}" for u, n in sorted(by_u.items())) + ". They stay in `deferred_findings` in the board file."]
out.write_text("\n".join(L) + "\n")
print("wrote", out)
