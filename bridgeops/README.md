# BridgeOps: SimOps-style crew coordination on the grokathon bridges data

Seven MassDOT maintenance crews and a District Bridge Engineer schedule next week's work through a neutral referee.
That work is the open work orders plus the urgent deficiencies read out of the inspection-report PDFs (text and OCR
of the scans).
- The referee refuses any move that breaks a site rule, says which rule, and offers an alternative.
- A change is applied only when every required party has signed. The engineer signs for emergencies, repairs, and Poor or posted bridges.
- Every call is logged and replayable.

It runs on **Nanda Town** (the same harness as `nandatown/examples/simops`). The referee is local and reads a board
built from the dataset, because the hosted SimOps only plays its own data-center cases.

## Files
| File | What it is |
|---|---|
| `extract_reports.py` | Inspection PDFs → `deficiencies.json`: one row per deficiency (element, qty, severity, urgency) with its file, page and method (`text` or `ocr`). Scans are OCR'd and scored against their text twins |
| `build_board.py` | Dataset → `board_week_*.json`: open, scheduled and winter-deferred work orders, plus (with `--deficiencies`) Immediate/ASAP findings as tasks; crews as seats; priority + `why` for each task; `review_flags` and `deferred_findings` |
| `bridge_referee.py` | The referee. Tools: `get_board, my_brief, propose, request_handoff, accept_handoff, reject_handoff, simulate_plan, commit_week`, plus `report_incident` (Highway Ops). `verify()` checks invariants I1–I7 and replays the log, including the week close |
| `bridgeops_plugin.py` | Town roles `bridge-desk`, `bridge-crew`, `bridge-engineer`, `bridge-rogue` + validator `bridgeops_week` |
| `scenario_*.yaml` | 10 cases (below) |
| `run_all.sh` | Runs every case and compares each verdict with the expected one |
| `traffic.py` | Traffic layer → `traffic.json`: bridge location, ADT, lanes, trucks (NBI), the **alternate route** a closure forces (OSRM on OpenStreetMap roads, else NBI's detour length), delay per closure day, work window, which other board bridges sit on each detour |
| `live_traffic.py` | **Live TomTom data** (needs your key in `.env`, never committed): current vs free-flow speed at each bridge, and every jam, road closure and roadworks around the districts. Closures/roadworks still active next week feed `scenario_live.yaml`. Output `live_traffic.json` stays local (TomTom terms) |
| `make_map.py` | Signed week + traffic layer → `map_week_*.html`: live OpenStreetMap map, pick a day, see closures, the route each interrupts and its detour, delay per district vs budget, holidays, incidents; optional live TomTom traffic layer |
| `make_schedule.py` | Evidence bundle (+ board) → `schedule_week_*.md`: signed week per crew, escalations, ranked backlog with reasons and source PDF/page, engineer review flags, deferred findings |
| `schedule_week_2026-12-07.md`, `town_week_2026-12-07.html` | Output of the clean run, and Town's visualizer for it |
| `schedule_week_2026-12-07_traffic.md`, `map_week_2026-12-07.html`, `map_week_2026-12-21_holiday.html` | Output of the traffic runs (incident week, Christmas week): open the maps in a browser |

## Run it
```bash
# once: Town in a venv (see nandatown/examples/simops/README.md)
git clone https://github.com/iggyops/nandatown -b integration/simops-week9
cd nandatown && python3 -m venv .venv && source .venv/bin/activate && pip install -e '.[dev]' pandas && cd -
pip install pypdf rapidocr-onnxruntime   # PDF text + OCR (pip only, no tesseract needed)

# 1. deficiencies from the inspection PDFs (~15 s with OCR; --no-ocr skips the scans)
python extract_reports.py <grokathon>/data/bridges --out deficiencies.json

# 2. board from the dataset (grokathon repo cloned somewhere)
python build_board.py <grokathon>/data/bridges --deficiencies deficiencies.json --week-start 2026-12-07 \
    --out board_week_2026-12-07.json

# 2b. traffic layer (OSRM routes ~1 request/s, cached in traffic.json; --no-route = NBI detours only, offline)
pip install holidays
python traffic.py <grokathon>/data/bridges --zones board_week_2026-12-07.json --out traffic.json
python build_board.py <grokathon>/data/bridges --deficiencies deficiencies.json --traffic traffic.json \
    --out board_week_2026-12-07_traffic.json
python build_board.py <grokathon>/data/bridges --deficiencies deficiencies.json --traffic traffic.json \
    --week-start 2026-12-21 --out board_week_2026-12-21_traffic.json

# 3. one week, then inspect it
nandatown run scenario_clean.yaml --out /tmp/bridgeops-lab
nandatown replay /tmp/bridgeops-lab/<run id> --kind bridge_call
nandatown visualize /tmp/bridgeops-lab/<run id>
python make_schedule.py /tmp/bridgeops-lab/<run id> schedule.md board_week_2026-12-07.json
python make_map.py /tmp/bridgeops-lab/<run id> board_week_2026-12-07_traffic.json map.html   # traffic runs

# 3b. live (optional): TomTom key in .env as TOMTOM_API_KEY=..., then
python live_traffic.py --board board_week_2026-12-07_traffic.json      # writes live_traffic.json (local only)
nandatown run scenario_live.yaml --out /tmp/bridgeops-lab
python make_map.py /tmp/bridgeops-lab/<run id> board_week_2026-12-07_traffic.json map_live.html \
    --live live_traffic.json --embed-key                                # local only: has your key

# 4. every case
./run_all.sh /tmp/bridgeops-lab
```
Each run is deterministic (seed 42); all ten take under a minute. `live` depends on the day's TomTom snapshot.

## From inspection PDFs to tasks
| Step | What happens |
|---|---|
| Read | 90 text reports (61 current, 29 prior) → 418 deficiency rows, no gaps in item numbers. The one report with 0 rows really says "No deficiencies" |
| OCR | The 10 image-only scans are OCR'd (rapidocr). Rows are rebuilt from box positions because OCR drops spaces and scrambles token order. **35 of 36 rows match the text twin exactly**; the miss is S-17-009 SUB/Piers 453 SF |
| Pick | Per bridge: the latest routine report, plus any newer special report |
| Category | Urgency `Immediate` → Emergency, `ASAP` → Repair. These 93 go on this week's board. `Prioritize` (98) and `Schedule` (116) are next-cycle work: kept in `deferred_findings`, not scheduled |
| Priority | urgency + severity + bridge condition + posted/closed + ADT, +10 if new or worse than the prior-cycle report |
| Crew | In-house crews take deck-side items (railing, signs, wearing surface, joints, deck, load rating); winter blocks deck/joint work for them. Everything else (superstructure, substructure, channel, culvert) goes to the district contractor |
| Hours | EA × 2 h, SF ÷ 25, LF ÷ 20, clamped to 4–40 h (an assumption: the reports carry no hours) |
| Flags | Report 2+ years old (56 bridges: confirm before mobilizing). Urgency that doesn't fit severity (B-16-586 signs: Minor but Immediate) |

Each inspection task's `why` names its report file, page and method, so a reviewer can open the source.

## Traffic, holidays and alternate routes
Every task on a traffic board is a lane closure that pushes drivers onto another road. The referee knows which
road and what it costs, and a new seat, the **Highway Operations Center**, watches the network.

| Piece | How it works |
|---|---|
| Alternate route | For each bridge, OSRM (OpenStreetMap roads, no key) routes a short trip across it, then the fastest route between the same two points that stays clear of it: OSRM's own alternatives first, else forced through a waypoint to one side. On this board 66 of 129 bridges get a real OSRM route; 32 have another job bridge on their detour. Where no route is found, NBI item 19 (the inspector's detour length) is used |
| Delay | Lanes close only in the work window, so only that window's traffic detours: ADT × window share (off-peak 9–3 ≈ 32%, night 8 pm–5 am ≈ 12%) × day-of-week factor × diverted share (all of it on 1–2 lane bridges, 1/lanes otherwise) × extra km ÷ 40 km/h |
| Work window | Bridges over 10,000 vehicles per lane per day are night work; the rest off-peak days |
| Holidays | US + Massachusetts holidays (`holidays` package, Patriots' Day included). No lane closures on a holiday or the working day before it (holiday travel), modelled on MassDOT's holiday lane-closure restrictions. Emergency work is exempt |

New referee rules: `holiday_moratorium`, `detour_conflict` (never close a bridge that is on another closure's
alternate route the same day), `traffic_budget` (a district's closures add at most N vehicle-hours of delay a day;
default 6 typical closures, never less than the biggest single one; emergencies exempt), `incident_on_detour`, and
`traffic_signoff` (the top 10% highest-delay closures need the Highway Operations Center's signature too). Invariant
I7: no placed closure breaks a traffic rule.

How the agents cope:
- **Crews** start each job on the open days with the least delay, and the referee's suggested moves are the
  feasible days with the least delay. On a holiday week they plan around the closed days.
- **The Highway Operations Center** signs the high-delay closures, and reports live incidents. An incident blocks
  every closure whose detour runs through it that day; committed closures it hits are **bumped** back to their crew.
- **Crews re-plan** bumped jobs on a clear day, hand them off, or (emergencies) escalate to the engineer.
- **`make_map.py`** draws it: each closure, the route it interrupts and its detour, delay per district against the
  budget, holidays and incidents, on live OpenStreetMap tiles. Paste a TomTom key for a live traffic-flow overlay.

## Rules the referee enforces
| Rule | From the data |
|---|---|
| `zone_exclusive` | one crew per bridge per day (one lane closure); that crew may do several jobs there |
| `crew_limit` | `HOURS_PER_WEEK_AVAILABLE / 5` per day, counting committed work and open drafts (a draft holds its slot) |
| `skill_match` / `winter_restriction` | `CAN_DO` / `CANNOT_DO`; no deck concrete or joint work by in-house crews Dec 1 – Mar 31 |
| `precedence` | emergency shoring before other work on the same bridge |
| `not_yours` | a crew places only its own work; anything else goes through a handoff the other crew accepts |
| `engineer_signoff` | Emergency or Repair work, or work on Poor or posted bridges, needs the engineer's signature |

## Results (week of 2026-12-07; `./run_all.sh`)
Board: 352 tasks on 129 bridges (259 work orders + 93 inspection findings), about 3,770 h of demand against 640 h of
crews.

| Case | What happens | Verdict |
|---|---|---|
| `clean` | 80 jobs placed and signed (72 work orders, 8 inspection findings; 57 also signed by the engineer), 153 moves refused with a rule, every crew at or under its hours. **7 of 14 emergencies placed** (incl. Conway C-20-004's critical superstructure findings). **7 don't fit** (North Adams N-14-007's 3 findings on the D1 contractor, 4 shorings on D6/D1 contractors) and are escalated to the engineer with a recorded decision | PASSED |
| `duplicate` | Transport delivers an accept and two commits twice: refused `not_open` / `already_signed`, nothing applied twice | PASSED |
| `late` | One crew's commit is held past the close: the crew is stuck all week, its 55 late writes are refused `week_closed`, and its thread expires. Its Immediate finding is never placed by the crew, so **the desk escalates it at close** (no emergency is dropped because a crew went silent) | PASSED |
| `forged` | A rogue forges 121 calls as D6-BRG1: all stopped by Town's hmac auth | PASSED |
| `forged_weak_auth` | Same with auth off: all 121 reach the referee and are refused `unauthorized` (no seat token) | PASSED |
| `traffic` | Same week with the traffic layer and the Highway Operations Center seat: **71 jobs** placed (vs 80 without traffic limits), 6 high-delay closures also signed by Highway Ops. Refusals now include `detour_conflict` and `traffic_budget`; crews pick the lowest-delay days. Delay 1,395–2,185 vehicle-hours a day | PASSED |
| `holiday` | Christmas week (2026-12-21): Thu 12/24 (travel day) and Fri 12/25 have no lane closures except emergencies. **47 jobs** fit in three days; delay on Thu/Fri drops to 111 / 54 vehicle-hours (emergency work only) | PASSED |
| `incident` | Wednesday: a water-main break in the South End on the Shawmut Ave detour. Highway Ops reports it mid-week; the referee bumps the 2 closures whose detour it blocks (B-16-080, B-16-043), both crews re-plan, and with every other day already full they go to the top of the backlog instead of being forced in | PASSED |
| `live` | Real TomTom snapshot: 98 road closures/roadworks still active next week reported before planning. 9 block a job bridge's detour (e.g. West Roxbury Pkwy for B-16-181, Ipswich St near Fenway on Monday for three Boston bridges). Crews avoid those days (`incident_on_detour`); **75 jobs** placed. Runs with no incidents if there is no snapshot | PASSED |
| `trusting_desk` | Negative control: a desk that picks the seat from the sender name lets 2 forged writes land. The referee's own audit still passes, because every call it saw carried a valid token. **The token has to travel with each request** | FAILED (on purpose) |

Validator stages: `referee_discovered, briefs_private, rules_enforced, signed_by_all, engineer_signed, applied_once,
forged_seat_refused, stale_calls_refused, emergencies_handled, capacity_respected, traffic_respected, incidents_replanned, referee_verified`, plus Town's
own `ledger_conserved` and `privacy` (seat tokens and briefs never leave the run).

## What it shows the owner
- **Capacity reality:** the winter week has about 3,770 h of demand against 640 h of crews. The contractors are the bottleneck (D6 2,061 h, D1 916 h against 120 h each), because winter rules push deck and joint work to them and all structural findings are contract work.
- **Traffic is a constraint, not an afterthought:** each closure knows its alternate route and what it costs drivers. No two closures send traffic onto each other, holidays are respected, each district stays inside a daily delay budget, and live closures and roadworks from TomTom move work to clear days. The map shows all of it per day.
- **Reports become work:** findings in the PDFs (including scans) are scheduled next to the work orders, ranked on the same scale, and each one cites its report and page. Stale reports and odd urgency calls are flagged for the engineer instead of being trusted blindly. The output is a signed week plus a **ranked backlog where each priority is explained** (category, bridge condition, posted, traffic, days open, winter-blocked).
- **Nothing is dropped silently:** emergencies that don't fit go to the engineer as an escalation with the blocking rule. In the clean run, 3 shorings need extra contract hours.
- **Human sign-off and audit:** the engineer seat signs every safety-relevant change. Every proposal, refusal, signature and decision is a Town event, and `verify()` replays the log to the same board.

## Limits
- Work orders, inspection reports and crews are SIMULATED. Bridges and their condition are real (NBI 2025). Work-order durations come from `EST_HOURS`; inspection-task hours are an estimate from quantity.
- Traffic model: one lane closed, window shares and day factors are typical values, not MassDOT counts by hour; the budget (6 typical closures/day) is a tunable policy. OSRM's public server is a demo service (1 request/s). TomTom incidents are a snapshot of the day you fetch them; open-ended closures are assumed to last the week. A bumped job does not yet push out lower-priority work (next step: let an emergency displace it).
- Findings and work orders on the same bridge are not de-duplicated (a pothole WO and a wearing-surface finding may be the same defect). Crew D1-BRG3 appears in work orders but not in the crew calendar.
- Crews and the engineer are rule bots written for this test. In production, the engineer seat is a person at a review screen.
- The referee is in-process. It has no network or real identity grants. One week, five weekdays. OCR is checked only against scans that have a text twin; on a real scan with no twin, the 35/36 match rate is the only guide.
- `nandatown verify` does not load plugin files, so use `run_all.sh` to reproduce.
