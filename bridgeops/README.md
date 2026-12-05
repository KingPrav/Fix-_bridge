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
| `bridge_referee.py` | The referee. Tools: `get_board, my_brief, propose, request_handoff, accept_handoff, reject_handoff, simulate_plan, commit_week`. `verify()` checks invariants I1–I6 and replays the log |
| `bridgeops_plugin.py` | Town roles `bridge-desk`, `bridge-crew`, `bridge-engineer`, `bridge-rogue` + validator `bridgeops_week` |
| `scenario_*.yaml` | 6 cases (below) |
| `run_all.sh` | Runs every case and compares each verdict with the expected one |
| `make_schedule.py` | Evidence bundle (+ board) → `schedule_week_*.md`: signed week per crew, escalations, ranked backlog with reasons and source PDF/page, engineer review flags, deferred findings |
| `schedule_week_2026-12-07.md`, `town_week_2026-12-07.html` | Output of the clean run, and Town's visualizer for it |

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

# 3. one week, then inspect it
nandatown run scenario_clean.yaml --out /tmp/bridgeops-lab
nandatown replay /tmp/bridgeops-lab/<run id> --kind bridge_call
nandatown visualize /tmp/bridgeops-lab/<run id>
python make_schedule.py /tmp/bridgeops-lab/<run id> schedule.md board_week_2026-12-07.json

# 4. every case
./run_all.sh /tmp/bridgeops-lab
```
Each run is deterministic (seed 42) and takes about 1 second; all six take about 7 seconds.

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
| `trusting_desk` | Negative control: a desk that picks the seat from the sender name lets 2 forged writes land. The referee's own audit still passes, because every call it saw carried a valid token. **The token has to travel with each request** | FAILED (on purpose) |

Validator stages: `referee_discovered, briefs_private, rules_enforced, signed_by_all, engineer_signed, applied_once,
forged_seat_refused, stale_calls_refused, emergencies_handled, capacity_respected, referee_verified`, plus Town's
own `ledger_conserved` and `privacy` (seat tokens and briefs never leave the run).

## What it shows the owner
- **Capacity reality:** the winter week has about 3,770 h of demand against 640 h of crews. The contractors are the bottleneck (D6 2,061 h, D1 916 h against 120 h each), because winter rules push deck and joint work to them and all structural findings are contract work.
- **Reports become work:** findings in the PDFs (including scans) are scheduled next to the work orders, ranked on the same scale, and each one cites its report and page. Stale reports and odd urgency calls are flagged for the engineer instead of being trusted blindly. The output is a signed week plus a **ranked backlog where each priority is explained** (category, bridge condition, posted, traffic, days open, winter-blocked).
- **Nothing is dropped silently:** emergencies that don't fit go to the engineer as an escalation with the blocking rule. In the clean run, 3 shorings need extra contract hours.
- **Human sign-off and audit:** the engineer seat signs every safety-relevant change. Every proposal, refusal, signature and decision is a Town event, and `verify()` replays the log to the same board.

## Limits
- Work orders, inspection reports and crews are SIMULATED. Bridges and their condition are real (NBI 2025). Work-order durations come from `EST_HOURS`; inspection-task hours are an estimate from quantity.
- Findings and work orders on the same bridge are not de-duplicated (a pothole WO and a wearing-surface finding may be the same defect). Crew D1-BRG3 appears in work orders but not in the crew calendar.
- Crews and the engineer are rule bots written for this test. In production, the engineer seat is a person at a review screen.
- The referee is in-process. It has no network or real identity grants. One week, five weekdays. OCR is checked only against scans that have a text twin; on a real scan with no twin, the 35/36 match rate is the only guide.
- `nandatown verify` does not load plugin files, so use `run_all.sh` to reproduce.
