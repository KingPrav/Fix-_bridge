# Bridge inspection agent

Grok Bot Hackathon, Bridges track.

Engineers get more inspection reports than they have time to read, so serious problems slip through. This agent reads every report, checks it against MassDOT rules and the bridge inventory, ranks bridges by risk, and turns it all into one decision per bridge: what we do, when, with which crew, how traffic moves and what it costs. The engineer signs the decision; nothing leaves the system without a signature.

> Bridge identities and inventory (NBI) data are real. Inspection findings, work orders and crews are SIMULATED hackathon data and do not describe real conditions.

## What it does

| Stage | Module | Output |
|---|---|---|
| 1. Read text reports (deterministic, no LLM) | `agent/ingest/parse_text.py` | `reports`, `findings` with page citations |
| 2. Read scanned reports with Grok vision | `agent/ingest/extract_scans.py` | same tables, plus accuracy vs the text twin |
| 2b. Read real town reports with Grok (all rows marked for human check) | `agent/ingest/extract_public.py` | same tables, `source_label=PUBLIC` |
| 3. Rule checks, each citing its rule | `agent/rules/checks.py` | `flags` |
| 4. Risk ranking with reasons | `agent/rules/rank.py` | `priorities` |
| 5. Draft actions (never sent) | `agent/actions/drafts.py` | `drafts` |
| 6. Engineer review and signature | `agent/app/app.py` | `drafts.status`, `audit_log` |
| 7. Crew workload: job hours, backlog, what a critical job bumps | `agent/actions/crews.py` | `assignments` (on approval) |
| 8. Ask Grok about the queue (read-only lookups) | `agent/app/chat.py` | `audit_log` |
| 8b. Repair cost estimates and budget funding line | `agent/actions/costs.py` | `drafts.content_json.cost_estimate`, Costs view |
| 9. PDF of any approved or signed draft, with hash | `agent/actions/export.py` | download |
| 10. One decision per bridge, planned across all bridges and crews | `agent/decide/engine.py`, `calendar.py`, `act.py` | `decisions`, Decisions view |

Rules:

| Rule | Checks | Source |
|---|---|---|
| R1 | Critical findings must be Immediate, and only Critical findings may be Immediate | MassDOT BIH 4.6.4 |
| R2 | Report ratings that disagree with the inventory | BIH 4.10.3 (6-7) |
| R3 | Rating drops to 4, or from 4 to 3 | BIH 4.5.10 |
| R4 | Scour evidence while Item 113 says not scour critical | BIH 4.5.9 |
| R5 | Critical or Severe/ASAP findings with no open work order that addresses them; 1-month critical follow-up | BIH 4.7.3 |
| R6 | NOAA floods within 30 km since the last inspection of a scour-sensitive bridge | FHWA Item 113, BIH 4.5.9 |

Drafts: work orders (crew from the crews calendar, winter restriction, costs from real MassDOT bid prices), Critical Deficiency forms, Item 113 re-evaluation requests, inventory corrections, post-flood inspection requests, letters to towns, Small Bridge Program eligibility.

Costs: every work order is priced from real MassDOT bid tabulations (3 contracts, 2026). Report quantities (SF, LF, EA) are converted to bid units (CY, TON, LB) with named assumptions such as patch depth or riprap apron size; each estimate lists its bid items, unit prices and assumptions, and the Costs view lets the engineer change the assumptions, set a budget and see which work fits (critical first, then by risk rank). Painting, debris clearing and items with no matching bid unit are marked "needs estimator" instead of guessed. Estimates exclude mobilization, traffic control, design and contingency.

Crews: each work-order draft shows typical job hours (from closed work orders), each crew's queue and booked-through date, and for critical work which routine jobs would slip. The engineer picks the crew; approving creates a new work order in `assignments`. The agent never schedules on its own.

Decisions (home screen): for every bridge with open work the engine decides
- when: critical work now (BIH 4.7.3); deck and joint work after the winter rule (Apr 1); in-stream work in summer low flow (Jul 1); holiday windows (shopping season, Christmas, New Year, February vacation, Patriots' Day, July 4, college move-in) moved around on busy routes; a weather buffer from NOAA winter storm counts for the county;
- who: crews are shared across all bridges week by week so none sit idle and critical work goes first; if critical work cannot finish within a month it says an extra crew is needed;
- traffic: it compares work from below, alternating one lane, off-peak or night lane closures and full closure with detour, and picks the least public delay (vehicle-hours) using ADT, trucks, lanes and detour length from the NBI; full closure is ruled out with no detour, on the national network, or with trucks and a posted bridge nearby;
- consequences: delay, trucks, transit and school buses to notify, emergency access, crew work that slips, cost; and the options not chosen, with why.
Signing a decision approves its work orders, books the crews and re-plans the other bridges. The engineer can change the traffic plan (with a reason) or reject it. Gaps stated on screen: no transit route data, no road network (detour risk uses posted bridges nearby), no equipment data.

Human sign-off follows MassDOT BIH 4.10: drafts are routed to the role that must sign; reports with any rating of 5 or below need the DBIE personally. Every signature stores a SHA-256 hash of the exact content; the audit log is append-only (enforced by database triggers).

## Run it

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
```

Put the hackathon data in `data/bridges/` (from https://github.com/Enlaye/Grokathon, folder `data/bridges`), or set `BRIDGES_DATA_DIR`.

```bash
cp .env.example .env        # add XAI_API_KEY, GROK_VISION_MODEL and GROK_TEXT_MODEL to enable the Grok parts
python run_pipeline.py      # builds agent.db and runs every acceptance check
streamlit run agent/app/app.py
```

Each stage also runs on its own, e.g. `python -m agent.rules.checks`.

## Guardrails

- The source data is opened read-only; the agent writes only to `agent.db`.
- No value is invented: anything unreadable is stored as empty and marked for human review.
- Inconsistent codes in reports are stored as written so the rules can flag them.
- Costs only come from real bid items, with every unit conversion assumption shown; otherwise the draft says "needs estimator".
- Grok-read real reports must quote the text they came from; quotes not found in the PDF get low confidence, and every row needs a human check.
- The chat can only read. It cannot sign, approve, edit or assign.
- The agent never sends, signs or changes official records. Only people do, and every action is logged.
