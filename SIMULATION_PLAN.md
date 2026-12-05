# BridgeWatch MA: simulation and decision layer plan

Status: plan only, nothing built yet. Written 2026-12-05 from nine research notes in [docs/research/](docs/research/) (about 240 references; each note marks what was checked against the source and what wasn't).

**Goal.** Give the bridge desk a map of one quarter (13 weeks) that shows traffic, holidays, parades and festivals, and weather as spots and areas. Each maintenance crew is simulated as its own agent. A decision layer proposes a quarterly plan, the crews push back, and the plan is revised until it holds. An engineer then approves it.

**Target quarter.** Q1 2027: Mon 4 Jan to Fri 2 Apr 2027 (13 weeks). The quarter can be changed in settings.

---

## 0. Decisions needed from you first

These conflict with the current [CLAUDE.md](CLAUDE.md) rules or the data, so the build waits on them.

| # | Decision | Why | Recommendation |
|---|---|---|---|
| D1 | **"Agents" are rule-based, not AI.** CLAUDE.md bans LLM agents. | Each crew agent follows fixed rules (skills, district, hours, winter limits) and bids or declines with a reason code. | Keep it rule-based. It is explainable and repeatable, which is what auditors want. |
| D2 | **Allow outside public data** (holidays, Boston events, Red Sox schedule, NOAA daily weather) in a separate `data-external/` folder. CLAUDE.md currently allows only `data/bridges/`. | Holidays, parades, festivals and daily weather are not in the dataset. | Allow it, read-only, with source and download date shown in the UI. Otherwise the event and weather layers become pure assumptions. |
| D3 | **Label the assumptions.** Event traffic multipliers, freeze-thaw damage rates and treatment benefits for washing, bearings and joints have no reliable published values. | The research found ranges, not Massachusetts-calibrated numbers. | Show them as "Assumed" settings with the range and source, editable by the engineer. |
| D4 | **Missing crew D1-BRG3** (127 work orders, no row in the crew calendar) and **no crew for District 4** (5 Somerville bridges). | The crew agents need a full roster. | Add D1-BRG3 as an assumed in-house crew like D1-BRG2, and route District 4 to the District 6 contractor. Both labelled Simulated. |

---

## 1. What the research says, in short

| Area | Finding that shapes the build | Note |
|---|---|---|
| Traffic | Closure cost = FHWA work-zone road-user cost. Full closure ≈ ADT × detour km × (vehicle cost + time cost). Hourly traffic = ADT × monthly × day-of-week × hourly factors (FHWA Traffic Monitoring Guide 2022). | [01](docs/research/01-traffic-events.md) |
| Holidays | MassDOT suspends lane closures on holiday weekends and the days around them (e.g. Thanksgiving: 5 am Tue to 5 am Mon). Treat these as **blocked days**, not a cost. | [01](docs/research/01-traffic-events.md) |
| Events | FHWA's five planned-special-event types each get a footprint: a venue circle (Fenway, TD Garden), a route line (Marathon, parades), an area (Esplanade), or a corridor (foliage weekends). Sources: Boston special-event licences (8,604 rows), the MLB schedule API and Nager.Date. | [01](docs/research/01-traffic-events.md) |
| Weather | Replay real past years. Each run draws one year from 1996–2025 and replays its daily weather (Boston Logan `USW00014739`, Pittsfield `USW00014763`). In Q1 about 95% of Boston days and 99% of Pittsfield days are below 40 °F or wet. | [02](docs/research/02-weather.md) |
| Weather → work | A flood or heavy-rain day triggers a damage inspection for bridges over water with an unknown or critical scour code (23 CFR 650). Freeze-thaw days raise the chance of deck patching on decks rated 5 or lower (assumed rate). | [02](docs/research/02-weather.md) |
| Season limits | No concrete or waterproofing Dec 1–Mar 15 (MassDOT; the crew calendar says Mar 31). Concrete needs at least 40 °F (ACI 306R). Painting needs at least 45 °F and humidity of 85% or less. Joint sealant needs 45–80 °F. | [02](docs/research/02-weather.md), [06](docs/research/06-preservation.md) |
| Strategy | **Preservation first, not worst first** (FHWA 2018, 23 CFR 515). Ratings 7–9 get cyclical work, 5–6 condition-based work, and 4 or below rehab or replace. Practitioners: fix the joints first, flush every spring, switch from patching to an overlay once 15–20% of the deck is deteriorated. | [06](docs/research/06-preservation.md), [07](docs/research/07-rehab-replace.md), [08](docs/research/08-practitioners-orgs.md) |
| Benefits | Sealed decks stay at a rating 4.6–7.6 years longer; epoxy overlays add 5.4 years (Wisconsin study). Evidence for washing is weak (5% less salt uptake), so show it as "assumed". | [06](docs/research/06-preservation.md) |
| Costs | FHWA 2025 replacement cost for MA: $1,306/ft² (NHS) and $981/ft² (other); rehab is 68% of that. Real MassDOT bid prices price only 150 of 707 element treatments, so the $3.36M total is a floor, not an estimate. | [07](docs/research/07-rehab-replace.md), [09](docs/research/09-treatment-matrix.md) |
| Crews | Use a Contract Net loop (announce → bid or decline → award) with sequential single-item auctions, plus a light repair step. Crew performance barely differs (1.08–1.14× estimated hours), so rankings must be pulled toward the group average and shown with intervals. | [03](docs/research/03-crew-agents.md) |
| Decision | A small optimisation model (MILP) solved by HiGHS in WebAssembly (`highs` on npm). It maximises risk reduction minus cost and traffic delay. Inspection due dates are hard limits; blocked days are never offered. Explain "why not this job" by re-solving with it forced in. | [04](docs/research/04-decision-layer.md) |
| Map | Layers: weather areas → event areas → traffic heat → work sites → crew trails (deck.gl TripsLayer via `@deck.gl/maplibre`) → crew dots → bridges. The simulation runs in a Web Worker with a seeded random generator; the time slider only looks up stored state. | [05](docs/research/05-map-and-data.md) |
| Massachusetts context | ASCE 2026: bridges graded D+, 9.4% poor, 459 posted, 44 closed. MassDOT reports about half of its maintenance spend is reactive. | [08](docs/research/08-practitioners-orgs.md) |

---

## 2. How it fits together

```
 data/bridges (read-only)                 data-external/ (D2, read-only, dated)
 ├ bridges, ratings, elements             ├ holidays (Nager.Date + MA rules)
 ├ unit costs, work orders, crews         ├ Boston special events, Red Sox schedule
 └ storm events                           └ GHCN-Daily weather 1996–2025 (2 stations)
            │                                          │
            ▼                                          ▼
 ┌──────────────────── Scenario builder (seeded) ─────────────────────┐
 │ calendar: 13 weeks × days, blocked days (holidays, events)          │
 │ weather: replayed year → daily state per district                   │
 │ traffic: hourly demand per bridge, closure cost per day             │
 └─────────────────────────────────┬───────────────────────────────────┘
                                   ▼
 ┌──────────────── Work generator (candidate jobs) ───────────────────┐
 │ 1 decision-tree priority (main ranking) + evidence points           │
 │ 2 element treatment matrix (CS → treatment, pay item, crew skill)   │
 │ 3 preservation cycles (washing, sealing, joints, bearings)          │
 │ 4 open work orders (Simulated) + inspections due                    │
 │ 5 weather-triggered jobs (post-flood inspection, freeze-thaw patch) │
 └─────────────────────────────────┬───────────────────────────────────┘
                                   ▼
 ┌────────── Decision layer (HiGHS MILP) ◀──────▶ Crew agents ────────┐
 │ propose plan → each crew: accept / decline + reason / counter       │
 │ ← reason becomes a constraint or price → re-solve (≤ K rounds)      │
 │ every message → event log                                           │
 └─────────────────────────────────┬───────────────────────────────────┘
                                   ▼
 ┌──────── Day-by-day simulation (Web Worker, seeded) ────────────────┐
 │ crews travel, work, get stopped by weather, emergencies pop up      │
 │ output: daily snapshots + event log → map, timeline, KPIs           │
 └─────────────────────────────────┬───────────────────────────────────┘
                                   ▼
            Bridge desk: map + time slider, plan table, crew panel,
            "why / why not" panel, engineer sign-off (versioned, hashed)
```

---

## 3. The layers in detail

### 3.1 Calendar and blocked days
- 13 weeks × 5 working days (weekends allowed for emergencies only).
- **Holidays:** federal holidays from Nager.Date plus MA rules: Patriots' Day (3rd Monday of April), Evacuation Day (Suffolk, March 17), and MassDOT moratorium windows around holiday weekends. Each is a blocked day for lane closures, district-wide.
- **Events** (Simulated unless taken from a feed): a footprint plus a time window. Bridges inside the footprint are blocked for closures during the window. Examples for Q1: Bruins and Celtics home games at TD Garden (venue radius 1.5 km), St. Patrick's Day parade in South Boston (route buffer 300 m), winter festivals. The Boston special-events licence feed gives real permitted events.
- Map: dashed areas for events and a top banner for holiday days, each labelled with its name and source.

### 3.2 Traffic
- Hourly demand per bridge = `ADT_029 × growth × monthly factor × day-of-week factor × hourly share` (FHWA Traffic Monitoring Guide 2022 default curves; Saturday about 0.86 and Sunday about 0.73 of the weekly mean).
- Closure cost per day:
  - **Lane closure:** queue delay from hourly demand against the reduced capacity, times value of time.
  - **Full closure:** `ADT × detour km × (vehicle cost per km + time cost per km)`.
- **Data fixes:** 21 bridges with detour 0 and 4 with detour 199 are treated as "unknown" and given the district median with a flag. 5 bridges with ADT 0 are flagged and excluded from cost.
- Map: a heat layer weighted by closure cost on the days a closure is planned.

### 3.3 Weather
- Each run picks one replay year from 1996–2025, with the same year for both districts. Each day gets a state: **dry/workable**, **cold** (below 40 °F), **wet**, **snow**, **flood**.
- **Gates** (which work types a weather state stops) and **productivity factor** (wet = 0.6, snow = 0, assumed per Moselhi/El-Rayes).
- **Triggers:**
  - A flood day creates a post-flood inspection job for bridges over water with scour code 0–3, 6 or U.
  - Each freeze-thaw day adds a small chance (assumed, adjustable) of a deck-patch job on decks rated 5 or lower.
- Running 30 replay years gives a P10/P50/P90 band for "jobs done" and "days lost".
- Map: districts shaded by the day's weather with a text label, plus pins for historical storms (3,615 have coordinates).

### 3.4 Candidate jobs (the work generator)
Each job has: bridge, work type, quantity, crew skill, duration, weather gate, closure type, cost (pay item or "unpriced"), and source.
1. **Priority:** the decision-tree probability (the main ranking), plus the evidence points.
2. **Element treatments** from [09-treatment-applied.csv](docs/research/09-treatment-applied.csv): CS2 → preserve, CS3 → repair, CS4 → rehab or replace. Priced with real MassDOT bid prices where the units match; otherwise "unpriced".
3. **Preservation cycles** (FHWA 2018 Table 5, NYSDOT): flush every spring, seal decks every 4–5 years while rated above 5, reseal joints every 5–8 years, clean bearings every 4 years. Practitioners put joints first.
4. **Ratings 4 or below:** rehab or replace goes into the capital list (outside the quarter's crew work). Life-cycle cost uses the FHWA MA cost per ft² and road-user cost, discounted at 2%, 3.1% and 7% (the engineer picks).
5. **Open work orders** (259, Simulated) and inspections due in the quarter.
6. **Weather-triggered** jobs from 3.3.
- **Two lists, per practitioner advice:** about 30% of crew hours go to preservation and the rest to poor or critical bridges. Safety work is always first.

### 3.5 Crew agents (rule-based)
- **State:** id, district, size, hours per week, skills, booked-until date, winter limits, current location, queue, performance (shrunk estimate).
- **Rules in order** (the first that fails gives the decline reason): skill → district (or cross-district allowed) → booked-until date → winter or weather gate → hours left this week → closure blocked that day.
- **Bid** = extra travel + estimated hours × the crew's speed factor (pulled toward the group average) + overtime penalty.
- **Ranking:** speed, on-time rate and emergency response from Simulated work orders, shrunk toward the group mean (empirical Bayes), shown with intervals. Rankings break ties and set which crew is offered emergencies first. They are not used to punish crews.
- **Contractors** (D6- and D1-CONTRACTOR) bid on structural, scour and cold-weather concrete work. They cost more, are always available after their booked-until date, and can place concrete with cold-weather protection.
- **Known constraint:** District 6 in-house crews are booked until 15 Jan 2027, District 1 until 20 Dec 2026, and contractors until 28 Feb 2027. With winter limits on top, January is mostly inspections, drains, debris and emergencies. The simulation should show this, not hide it.

### 3.6 Decision layer (the back and forth)
1. **Propose:** HiGHS solves a small MILP: choose job × week.
   - Maximise: `Σ risk reduction − λ1·cost − λ2·road-user cost`.
   - Hard limits: inspections due, crew hours, skills, blocked days never offered, one closure per corridor per week, job order (inspect before repair).
2. **Announce:** each job goes to the crew agents, Contract Net style.
3. **Respond:** each crew accepts, declines with a reason, or counters with another week or a split job.
4. **Repair:** each decline reason has a fixed fix:
   - skill → send to a contractor
   - winter → move to April or defer
   - hours → split the job or move it a week
   - blocked day → shift the job
   - district → allow cross-district help, with a travel penalty
5. **Re-solve** with these as constraints or prices. A stability penalty stops jobs from bouncing between weeks. Stop when no crew objects, or after 5 rounds.
6. **Explain:** for each job, the score breakdown and the binding limits. For any job left out, re-solve with it forced in and report the cost change and the conflicting limits.
7. **Sign-off:** the engineer pins, excludes or approves each job and then the whole plan. Each plan version is saved, hashed and never changed. There is a time limit and a greedy fallback if HiGHS is slow.

### 3.7 The bridge desk screen
- **Map** with a time slider (13 weeks, one step per day) and play/pause controls; it never autoplays and respects reduced motion. Layers, bottom to top:
  1. Basemap
  2. Weather areas
  3. Event and holiday areas
  4. Traffic cost heat
  5. Work-site rings
  6. Crew trails (deck.gl TripsLayer)
  7. Crew dots
  8. Bridges, coloured by decision-tree probability
  9. Orange selection ring
- **Side panels:**
  - this week's plan by crew
  - the negotiation log (round by round)
  - why / why-not
  - KPIs: jobs done, hours used, days lost to weather or events, risk reduced, road-user cost, P10/P50/P90 across replay years
- Everything simulated carries the "Simulated" tag, and assumed values carry "Assumed".

---

## 4. Build phases (agents and skills per phase)

Each phase lists what can run in parallel as separate agents.

| Phase | Work | Parallel agents | Skills |
|---|---|---|---|
| S0 | Settle D1–D4 and update CLAUDE.md | — | — |
| S1 Data | (a) Fetch external data to `data-external/` with source and date: holidays, Boston events, Red Sox, GHCN-Daily for 2 stations. (b) Fix data quirks (detour 0/199, ADT 0, missing crew). (c) Estimate rating-drop probabilities from history. | 3 agents (a, b, c) | `data:explore-data`, `data:validate-data` |
| S2 Engines | (a) Scenario builder (calendar, weather, traffic). (b) Work generator (treatments, cycles, triggers). (c) Crew agents and the Contract Net loop. (d) HiGHS model and repair loop. All in `web/src/sim/`, pure TypeScript, seeded, with unit tests. | 4 agents | `data:sql-queries` |
| S3 Runner | Web Worker runner, daily snapshots, event log, 30-replay-year batch | 1 agent | — |
| S4 Screens | (a) Desk map with layers and slider. (b) Plan, crew and negotiation panels. (c) Why-not and sign-off with versioning. | 3 agents | `ui-ux-pro-max`, `dataviz` |
| S5 Polish | Unslop pass, plain copy | 1 agent | `unslop`, `humanizer` |
| S6 Verify | Check numbers against the data, run 30 seeds, click through every screen | 1 agent + me | `run`, `data:validate-data`, browser |
| S7 Review | `simplify`, `code-review`, `security-review` | — | — |

Rough size: S1–S3 take about a day each; S4 takes 1–2 days. A one-hour demo cut: S2(a, c) + S3 + S4(a) with a greedy planner instead of HiGHS.

---

## 5. Risks

| Risk | Mitigation |
|---|---|
| The plan looks precise but runs on assumptions | Every assumed value is a visible setting with its range and source, and results show P10–P90 |
| Crew rankings are mostly noise | Pull them toward the group average, show intervals, and use them only for tie-breaks |
| A winter quarter shows little crew work | Show it honestly, and let the engineer switch to Q2 to compare |
| Cost totals are distorted by one contract's bearing prices | Show priced and unpriced counts; let the engineer pick engineer's-estimate vs low-bid prices |
| mass.gov blocks automated reads (MassDOT 2023 asset plan, handbook) | Read these by hand before quoting MassDOT targets |
| HiGHS is slow inside a route handler | Time limit plus greedy fallback; run in a worker |

---

## 6. Research index

| # | Note | Topic |
|---|---|---|
| 01 | [traffic-events](docs/research/01-traffic-events.md) | Work-zone road-user cost, traffic factors, holidays, special events, MA feeds |
| 02 | [weather](docs/research/02-weather.md) | Replay years, stations, weather gates, flood and freeze-thaw triggers |
| 03 | [crew-agents](docs/research/03-crew-agents.md) | Contract Net, auctions, workforce routing, crew ranking, TS libraries |
| 04 | [decision-layer](docs/research/04-decision-layer.md) | MILP with HiGHS, deterioration model, back-and-forth loop, explanations |
| 05 | [map-and-data](docs/research/05-map-and-data.md) | Data audit with real numbers, map layer stack, worker architecture |
| 06 | [preservation](docs/research/06-preservation.md) | FHWA preservation guide, treatment intervals, evidence on benefits |
| 07 | [rehab-replace](docs/research/07-rehab-replace.md) | Rehab vs replace rules, life-cycle cost, ABC, MA unit costs |
| 08 | [practitioners-orgs](docs/research/08-practitioners-orgs.md) | Agencies, practitioner themes, MA numbers, rules of thumb |
| 09 | [treatment-matrix](docs/research/09-treatment-matrix.md) + [CSV](docs/research/09-treatment-applied.csv) | Element treatments priced with real MassDOT bids, applied to 104 bridges |
