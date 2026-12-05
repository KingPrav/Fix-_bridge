# 03: Crews as agents and how to allocate work among them

Research note for BridgeWatch MA. This is a planning document; nothing here is built yet.
Constraint carried throughout: **no LLM in the app**. Every agent is rule-based and every allocation step is deterministic given a seed.
All crew and work-order data is from `SIMULATED_*` files and must be labelled "Simulated" in the UI.

## Summary

- **Use a market protocol driven by a central planner, with a real optimiser behind it.** Contract Net (Smith 1980) supplies the "announce, bid or decline, award" message loop. A sequential single-item (SSI) auction (Koenig et al. 2006; Lagoudakis et al. 2005) decides each award. Ruin-and-recreate / ALNS repair (Schrimpf et al. 2000; Ropke & Pisinger 2006) then improves the plan. The literature supports this combination for "agents bid for tasks with routing costs" (Dias et al. 2006). It also gives the visible back-and-forth the user wants without an LLM.
- **The problem is a multi-period workforce scheduling and routing problem (WSRP), not a classic ABM.** Skills, time windows, team-based crews and travel between sites are exactly the WSRP/technician routing features (Castillo-Salazar et al. 2016; Kovacs et al. 2012; Zamorano & Stolletz 2017). Agent-based modelling adds the per-crew state, reaction rules and an event log for animation. Describe the model with ODD (Grimm et al. 2020).
- **In this dataset, measured crew performance barely differs between crews, so rankings must be shrunk.** Profiling `SIMULATED_work_orders.csv` (2,784 closed orders): the mean actual/estimated-hours ratio per crew ranges only 1.08 to 1.14, while the per-order SD is about 0.29. Emergencies number 1 to 17 per crew. Raw rankings would mostly be ranking noise. Use empirical-Bayes / beta-binomial shrinkage (Efron & Morris 1975) and show intervals, not just ranks.
- **Hand-roll the simulation in TypeScript and add a solver only if needed.** There is no maintained TS ABM framework that fits (AgentScript is GPL-3.0 and patch/turtle-oriented; SimJS and js-simulator are stale). OR-Tools has no official JavaScript API. A seeded PRNG plus a hand-written event loop, greedy SSI, and ALNS-lite all fit in a web worker for 7 crews x ~hundreds of tasks x 13 weeks. Use `highs` (HiGHS WASM, MIT, active) only for an optional exact weekly assignment check.
- **Ask for the data that is missing before building.** Depot/yard locations, per-task due dates, the mapping from bridge condition to task list, and the 8th crew (`D1-BRG3`) all need answers. `D1-BRG3` appears in work orders but not in the crew calendar. These are listed under Risks.

---

## Recommended agent design (ODD-style)

Structured per the ODD protocol, second update (Grimm et al. 2020). Seven elements, kept in their numbering.

### 1. Purpose and patterns
- **Purpose:** produce a 13-week (one quarter) maintenance plan that assigns bridge work items to the 7 MassDOT crews (Simulated). The plan has to respect skills, district, winter restrictions, booked-through dates and weekly hours. Also show *why* each assignment was made, as a replayable log of proposals, bids, refusals and revisions.
- **Patterns the model must reproduce** before anyone trusts it:
  - (a) Per-crew weekly hours never exceed `HOURS_PER_WEEK_AVAILABLE`.
  - (b) The share of work by category in the plan stays close to the historical mix (Routine ≈ 56%, Repair ≈ 29%, Preventive ≈ 13%, Emergency ≈ 2% of the 3,043 historical orders).
  - (c) Simulated durations, using calibrated ratios, reproduce the historical distribution of actual/estimated hours (median ≈ 1.1).
  - (d) Winter-restricted work types are deferred in Dec to Mar, matching the historical `Deferred - winter` status (89 orders).

### 2. Entities, state variables, scales
| Entity | State variables (source) |
|---|---|
| **Crew agent** (7) | `id`, `district`, `size`, `weeklyHours` (`SIMULATED_crews_calendar.csv`); `skills: Set<WorkType>` parsed from `CAN_DO`/`CANNOT_DO`; `winterRule` parsed from `WINTER_RESTRICTION`; `availableFrom` (`BOOKED_THROUGH`). Calibrated: `speedFactor` (shrunk actual/est ratio), `reliability` (shrunk on-time rate), `emergencyResponse` (shrunk days to close). Dynamic: `position` (lat/lon), `week`, `hoursUsed[week]`, `route[week]: TaskId[]`. |
| **Task** (work item) | `id`, `STRUCTURE_NUMBER_008`, location (from `DERIVED_bridges`), `workType`, `category`, `estHours`, `priority` (from condition data; defined in another research note), `window: [earliestWeek, latestWeek]`, `requiresContractor`, `winterSensitive`. Seeded from open/scheduled/deferred work orders plus condition-driven needs. |
| **Planner** (decision layer, 1) | Task pool, current assignment, round counter, revision policy, event log. |
| **Environment** | 200 bridges (points), 2 districts, travel-time function, calendar (13 weeks starting at plan date, with the winter window Dec 1 to Mar 31). |

Scales: time step = 1 week for planning; within a week, a day-level route sequence is used only for travel cost and map animation. Space is continuous lat/lon. Travel time = haversine distance x 1.3 detour factor / average speed. Both constants are assumptions to state in the UI; no routing API is needed.

### 3. Process overview and scheduling
Per planning run: `calibrate → generateTasks → for round = 1..K: announce → bid → award → feedback → revise → improve (ALNS-lite) → validate → emit plan + log`. Within a round, crews are processed in a fixed order (sorted by id) so the result is reproducible. Randomness (tie-breaks, ALNS destroy choices, Monte Carlo duration draws) comes from a single seeded PRNG.

### 4. Design concepts
- **Basic principles:** contract-net task allocation; SSI auctions; ruin-and-recreate local search; WSRP constraints.
- **Objectives (crew agent):** minimise its own marginal cost of taking a task = travel hours + expected work hours (`estHours x speedFactor`) + a lateness penalty if the task lands after its window. Crews do not "want" work. They bid honestly. This is the cooperative setting in which SSI auctions have known solution-quality bounds (Lagoudakis et al. 2005).
- **Objective (planner):** maximise priority-weighted tasks completed in-window, minus travel, minus a workload-imbalance penalty (see Fairness).
- **Sensing:** a crew sees only (i) the announced task, (ii) its own route and hours, (iii) the calendar. It does not see other crews' bids. This keeps it a genuine agent and keeps the log honest.
- **Interaction:** messages only, using a typed union: `CallForProposals | Bid | Decline{reason} | Award | Reject | Revision | Accept | Veto{reason}`.
- **Stochasticity:** optional Monte Carlo mode draws each task's duration from that crew's empirical (Simulated) ratio distribution, to give a p50/p90 finish week per crew.
- **Observation:** event log (for map replay), per-crew utilisation per week, unassigned tasks with reason codes, plan-level KPIs.

### 5. Initialisation
Load crews and work orders server-side via read-only `node:sqlite`. Calibrate crew parameters (formula below). Build the task pool. Each crew starts at its district depot (location unknown; see Risks) and is available from `max(planStart, BOOKED_THROUGH)`. With `BOOKED_THROUGH` of 2027-01-15 / 2027-02-28, much of a Dec 2026 quarter is already booked; the plan must show this clearly.

### 6. Input data
Static only: `SIMULATED_crews_calendar.csv`, `SIMULATED_work_orders.csv`, `DERIVED_bridges.csv` (locations, condition). No time-series drivers. Storm events (`PUBLIC_storm_events.csv`) could later inject emergency tasks as a scenario.

### 7. Submodels: crew agent rules
**Perception → eligibility (hard rules, in order; the first failure produces a `Decline` with that reason code):**
1. `SKILL`: the task's work type is in `CANNOT_DO`, or not covered by `CAN_DO`. Contractor-only work goes only to `*-CONTRACTOR`.
2. `DISTRICT`: task district ≠ crew district. Allowed only in revision round ≥ 2 as "mutual aid", with a travel penalty.
3. `BOOKED`: the task window ends before `availableFrom`.
4. `WINTER`: the task is winter-sensitive (deck concrete, joints) and every remaining week in its window falls in Dec 1 to Mar 31. For contractors, "concrete only with cold-weather protection" is modelled as allowed with a cost multiplier.
5. `CAPACITY`: no week in the window has `weeklyHours - hoursUsed[w] ≥ travel + estHours x speedFactor`.

**Action → bid:** for each feasible week `w` in the window, compute the cheapest insertion position in `route[w]` (cheapest-insertion heuristic). Bid = min over weeks of `(Δtravel + estHours x speedFactor) x (1 + lateness)`. Return the bid with its chosen week and position.

**Action → respond to revision:** on `Award`, insert and update hours. On a planner `Revision` (moving a task to another week or swapping tasks), re-check rules 1 to 5 and reply `Accept` or `Veto{reason}`. A crew never accepts an infeasible plan. That veto is the "crew pushes back" behaviour.

---

## Allocation protocol: back-and-forth with the decision layer

A planner-mediated Contract Net with SSI awards, then constraint-driven revision rounds. Every message goes to an append-only event log `{round, t, from, to, type, taskId, payload}`. The log drives the map animation and the "why" panel.

1. **Prepare (planner).** Build the task pool. Sort by priority (descending), then by window end (ascending). Freeze any `Scheduled` historical orders already tied to a crew as pre-commitments.
2. **Announce (Contract Net call-for-proposals).** The planner broadcasts the batch of unassigned tasks. To keep the log readable, announce in priority tiers (Emergency, then Repair, then Preventive, then Routine) instead of all at once.
3. **Bid / decline (crews).** Each crew returns `Bid{cost, week, position}` or `Decline{reason}` per task, using the rules above.
4. **Award (SSI auction).** Across all (task, crew) bids, award the single globally cheapest priority-weighted bid. Ties are broken by priority, then crew reliability, then seeded random. The winner inserts the task. Only the winner re-bids its affected tasks, because its marginal costs changed; other bids stay valid. Repeat until the tier is empty or no bids remain. This is the standard SSI loop. It is cheap, and it accounts for synergies between tasks because each bid is a marginal insertion cost (Koenig et al. 2006).
5. **Feedback.** The planner collects every task with zero bids, grouped by the dominant decline reason.
6. **Revise (planner rules; this is the "back and forth").** Apply the first applicable rule per unassigned task, then re-announce only those tasks:
   - `CAPACITY` → widen the window by ±1 week (up to the task's hard deadline); else split a task > 1 week of hours into week-sized parts; else offer to the district contractor.
   - `WINTER` → move to the first non-winter week in the quarter, or mark `Deferred - winter` (matches historical status).
   - `SKILL` → route to the contractor; if none is eligible, flag "needs contract".
   - `DISTRICT` / no in-district bids → allow cross-district mutual aid with a travel penalty.
   - `BOOKED` → shift to after `BOOKED_THROUGH`, or flag.

   Stop after K = 3 to 5 rounds, or when a round assigns nothing new.
7. **Improve (ALNS-lite, planner-proposed, crew-approved).** For a fixed iteration budget (e.g. 2,000 iterations or 300 ms in a web worker), destroy 10 to 20% of assignments using random, worst-cost or related removal (same bridge / nearby). Repair by re-running the SSI insertion. Accept by simulated-annealing criterion (Ropke & Pisinger 2006; Schrimpf et al. 2000). Every move is a `Revision` the affected crews must `Accept`; any `Veto` rejects the move. Keep it "lite": two destroy and one repair operator, fixed weights. Full adaptive weighting is optional.
8. **Balance check.** If the max−min crew utilisation gap within a district exceeds a threshold (e.g. 20 percentage points), run targeted relocate moves from the busiest to the least-busy crew. A move is allowed only if total cost rises by less than ε. Workload equity usually costs little to improve (Matl et al. 2018).
9. **Validate and emit.** Re-check all hard rules. Output the per-crew weekly route, unassigned list with reasons, KPIs, and the event log. The UI ends with the **engineer sign-off control**; each sign-off (or override) is logged, per project rules.
10. **Optional exact check.** Solve the weekly crew-to-task assignment as a small MIP with `highs` (WASM) to report the heuristic's optimality gap on the assignment part only (routing excluded). Useful for credibility; not required.

Why this choice over the alternatives:
- **CBBA** (Choi et al. 2009) is designed for *decentralised* agents with no central auctioneer and with communication limits. We have a central planner, so its consensus phase adds complexity with no benefit.
- **Bertsekas' auction algorithm** (1988) solves one-to-one assignment optimally, but it does not handle routes or multiple tasks per crew.
- **Free-form negotiation** (Jennings et al. 2001) is heavier than needed. Our "negotiation" is a fixed set of revision rules, which is easier to explain to engineers.

---

## Crew ranking formula

Rank for display and as a tie-breaker only. Allocation uses the per-task calibrated cost, not the composite score.

Per crew *c*, computed from Simulated closed work orders:

1. **Speed (hours accuracy).** For each order `y = ln(ACTUAL_HOURS / EST_HOURS)`. Per crew: mean `ȳ_c`, count `n_c`. Pooled mean `μ`, within-crew variance `σ²`, between-crew variance `τ²` (method of moments, floored at a small positive value). Shrunk estimate:
   `θ_c = w_c·ȳ_c + (1 − w_c)·μ`, with `w_c = τ² / (τ² + σ²/n_c)`
   `speedFactor_c = exp(θ_c)`. This is the James-Stein / empirical-Bayes estimator (Efron & Morris 1975). Ideally compute it per work type and category (Routine vs Repair), falling back to the crew-wide value when a cell has < 10 orders.
2. **Reliability (on-time closure).** `k_c` = orders closed within target days for their category, out of `n_c`. Beta-binomial shrinkage toward the pooled rate `p₀` with prior strength `m` (e.g. 20 orders):
   `r_c = (k_c + m·p₀) / (n_c + m)`. The dataset has no due-date field, so "target days per category" is an **assumption** (e.g. Emergency ≤ 2 days, Repair ≤ 30, Preventive/Routine ≤ 45). It must be shown and confirmed with MassDOT.
3. **Emergency response.** Median days open→closed on `Emergency` orders, shrunk the same way. Counts are 1 to 17 per crew, so with m = 10 most crews will sit close to the pool. Say so in the UI.
4. **Availability (not performance).** `a_c` = free hours in the quarter after `BOOKED_THROUGH` and the winter rules, divided by the quarter's nominal hours. Report it separately; do not blend it into "performance".

**Composite (display only):** `score_c = 0.4·z(−θ_c) + 0.4·z(r_c) + 0.2·z(−emergency_c)`, with z-scores across the 7 crews. Show a 90% interval (bootstrap over orders, seeded) next to each rank. Where intervals overlap, label crews as "not distinguishable". On the current data this will likely apply to most crews: profiled raw ratio means are 1.08 to 1.14, while the per-order SD is ≈ 0.29. The weights are a product choice, not a finding.

**Fairness:** report each crew's planned utilisation and the district max−min gap next to the rank, so a higher rank does not quietly turn into "gets all the work".

---

## Libraries

Checked 2026-12-05 via GitHub API / npm registry.

| Name | URL | Maintained? | Fit |
|---|---|---|---|
| Hand-rolled TS event loop + typed messages | n/a | n/a | **Recommended core.** ~300 to 500 lines: crew rules, SSI auction, revision rules, ALNS-lite, event log. Runs in a web worker or route handler. |
| `pure-rand` | https://github.com/dubzzz/pure-rand | Yes (v8.4.2, Jul 2026; repo active Dec 2026), MIT | **Recommended seeded PRNG.** Pure/immutable generators (xoroshiro128+, mersenne-twister, etc.), TS types. A 10-line `mulberry32`/`sfc32` is an acceptable zero-dependency alternative. |
| `seedrandom` | https://github.com/davidbau/seedrandom | Stable but dormant (v3.0.5; last repo push Apr 2024), MIT-style | Works; widely used. Second choice to `pure-rand`. |
| `highs` (highs-js) | https://github.com/lovasoa/highs-js (now under https://github.com/ERGO-Code/highs-js) | Yes (v1.16.0, Nov 2026; repo active Dec 2026), MIT | HiGHS LP/MIP compiled to WASM; runs in browser and Node. **Optional** exact check of weekly assignment. Must serve `highs.wasm`. |
| `javascript-lp-solver` | https://github.com/JWally/jsLPSolver | Yes (v1.2.0 published Nov 2026), Unlicense | Pure-JS LP/MIP, simple JSON model. OK for tiny models; slower than HiGHS on MIPs. |
| Google OR-Tools | https://developers.google.com/optimization | Active, but **no official JS API** (C++, Python, Java, .NET only) | Not usable without a non-TS service, which the stack rules forbid. |
| VROOM | https://github.com/VROOM-Project/vroom | Active (C++, BSD-2) | Strong VRP solver with skills and time windows, but a C++ binary/service. Not usable under stack rules. |
| AgentScript | https://github.com/backspaces/agentscript | Active repo (Nov 2026), npm v0.10.27; **GPL-3.0**; old `@redfish/agentscript` npm deprecated | NetLogo-style patches/turtles. Wrong abstraction (spatial grid) and copyleft licence. Not recommended. |
| SimJS (`simjs`) | https://github.com/btelles/simjs-updated | **Stale** (last commit 2016) | Discrete-event simulation; unmaintained. Not recommended. |
| `js-simulator` | https://github.com/chen0040/js-simulator | **Stale** (last push 2017) | MASON-style ABM; unmaintained. Not recommended. |
| `@turf/turf` | https://github.com/Turfjs/turf | Yes (v7.5.1, Dec 2026), MIT | Haversine distance and line interpolation for the crew-movement animation. Optional; haversine is 10 lines. |

---

## Risks and unknowns

- **Crew count mismatch.** Work orders reference 8 crews (`D1-BRG3`, 127 orders) but the calendar has 7. Decide: exclude, or treat as retired. Do not invent its calendar row.
- **No depot/yard locations** in the data. Travel cost and map start positions need a stated assumption (e.g. district centroid of its bridges), labelled as such.
- **No due dates or SLA targets.** "On-time" requires assumed category targets; ranking reliability depends heavily on them.
- **Task generation is the real driver of the plan.** The mapping from condition ratings / elements to work types and hours belongs in another research note. Without it, the plan only reshuffles open/scheduled/deferred orders (≈ 259 non-closed).
- **Skill parsing.** `CAN_DO` / `CANNOT_DO` are free text; the 13 work types must be mapped by a hand-written, reviewed table, not fuzzy matching.
- **Weak performance signal.** Shrinkage will compress rankings; engineers may expect bigger differences. The UI should say the data cannot separate most crews, and call all of it Simulated.
- **Quarter overlaps booked periods and winter.** A Dec to Feb quarter will look nearly empty for in-house crews. That is correct, but it needs a clear explanation, or the plan start should be user-selectable.
- **Heuristic quality is unproven on this instance.** SSI + ALNS is well supported in the literature, but there is no benchmark for this exact problem. Mitigate by reporting the optional HiGHS assignment gap and running multiple seeds (Lee et al. 2015 on run counts and output analysis).
- **No peer-reviewed ABM of bridge maintenance *crews* was found.** The closest are an ABM + discrete-event simulation of bridge-deck inspection crews (Abdelkhalek & Zayed 2020), an ABM of utility restoration crews (Walsh et al. 2018), and an infrastructure-financing ABM (Mostafavi et al. 2016). The design here borrows from multi-robot task allocation and WSRP; the transfer is our inference.

---

## References

All entries below were checked against a publisher, DOI registry, DBLP or institutional repository record during this research. Where only the abstract or metadata was seen, the paper's claims above are limited to what the abstract states.

1. Smith, R. G. (1980). The Contract Net Protocol: High-level communication and control in a distributed problem solver. *IEEE Transactions on Computers*, C-29(12), 1104 to 1113. DBLP: https://dblp.uni-trier.de/rec/journals/tc/Smith80a.html
2. Grimm, V., Railsback, S. F., Vincenot, C. E., Berger, U., Gallagher, C., DeAngelis, D. L., et al. (2020). The ODD protocol for describing agent-based and other simulation models: A second update to improve clarity, replication, and structural realism. *JASSS*, 23(2), 7. https://doi.org/10.18564/jasss.4259 (https://www.jasss.org/23/2/7.html)
3. Castillo-Salazar, J. A., Landa-Silva, D., & Qu, R. (2016). Workforce scheduling and routing problems: literature survey and computational study. *Annals of Operations Research*, 239(1), 39 to 67. https://doi.org/10.1007/s10479-014-1687-2
4. Kovacs, A. A., Parragh, S. N., Doerner, K. F., & Hartl, R. F. (2012). Adaptive large neighborhood search for service technician routing and scheduling problems. *Journal of Scheduling*, 15(5), 579 to 600. https://doi.org/10.1007/s10951-011-0246-9
5. Zamorano, E., & Stolletz, R. (2017). Branch-and-price approaches for the Multiperiod Technician Routing and Scheduling Problem. *European Journal of Operational Research*, 257(1), 55 to 68. https://doi.org/10.1016/j.ejor.2016.06.058
6. Pillac, V., Guéret, C., & Medaglia, A. L. (2013). A parallel matheuristic for the technician routing and scheduling problem. *Optimization Letters*, 7(7), 1525 to 1535. https://doi.org/10.1007/s11590-012-0567-4
7. Ropke, S., & Pisinger, D. (2006). An adaptive large neighborhood search heuristic for the pickup and delivery problem with time windows. *Transportation Science*, 40(4), 455 to 472. https://doi.org/10.1287/trsc.1050.0135
8. Schrimpf, G., Schneider, J., Stamm-Wilbrandt, H., & Dueck, G. (2000). Record breaking optimization results using the ruin and recreate principle. *Journal of Computational Physics*, 159(2), 139 to 171. https://doi.org/10.1006/jcph.1999.6413
9. Chao, I-M., Golden, B. L., & Wasil, E. A. (1996). The team orienteering problem. *European Journal of Operational Research*, 88(3), 464 to 474. https://doi.org/10.1016/0377-2217(94)00289-4. Relevant if the plan must pick the most valuable subset of tasks under limited crew hours.
10. Choi, H.-L., Brunet, L., & How, J. P. (2009). Consensus-based decentralized auctions for robust task allocation. *IEEE Transactions on Robotics*, 25(4), 912 to 926. https://doi.org/10.1109/TRO.2009.2022423 (open access: https://dspace.mit.edu/handle/1721.1/52330)
11. Lagoudakis, M. G., Markakis, E., Kempe, D., Keskinocak, P., Kleywegt, A., Koenig, S., Tovey, C., Meyerson, A., & Jain, S. (2005). Auction-based multi-robot routing. *Robotics: Science and Systems (RSS)*, 343 to 350. Record: https://research.google/pubs/auction-based-multi-robot-routing (full text not read; bound claims taken from citing literature).
12. Koenig, S., Tovey, C., Lagoudakis, M., Markakis, V., Kempe, D., Keskinocak, P., Kleywegt, A., Meyerson, A., & Jain, S. (2006). The power of sequential single-item auctions for agent coordination. *Proceedings of AAAI-06*, 1625 to 1629. https://cdn.aaai.org/AAAI/2006/AAAI06-266.pdf (author list from the AAAI record; verify before formal citation).
13. Dias, M. B., Zlot, R., Kalra, N., & Stentz, A. (2006). Market-based multirobot coordination: A survey and analysis. *Proceedings of the IEEE*, 94(7), 1257 to 1270. https://doi.org/10.1109/JPROC.2006.876939
14. Gerkey, B. P., & Matarić, M. J. (2004). A formal analysis and taxonomy of task allocation in multi-robot systems. *International Journal of Robotics Research*, 23(9), 939 to 954. https://doi.org/10.1177/0278364904045564. In its taxonomy our problem is single-task robots, single-robot tasks, time-extended assignment (ST-SR-TA).
15. Bertsekas, D. P. (1988). The auction algorithm: A distributed relaxation method for the assignment problem. *Annals of Operations Research*, 14, 105 to 123. https://doi.org/10.1007/BF02186476
16. Jennings, N. R., Faratin, P., Lomuscio, A. R., Parsons, S., Wooldridge, M. J., & Sierra, C. (2001). Automated negotiation: Prospects, methods and challenges. *Group Decision and Negotiation*, 10(2), 199 to 215. https://doi.org/10.1023/A:1008746126376
17. Efron, B., & Morris, C. (1975). Data analysis using Stein's estimator and its generalizations. *Journal of the American Statistical Association*, 70(350), 311 to 319. https://doi.org/10.1080/01621459.1975.10479864
18. Matl, P., Hartl, R. F., & Vidal, T. (2018). Workload equity in vehicle routing problems: A survey and analysis. *Transportation Science*, 52(2), 239 to 260. https://doi.org/10.1287/trsc.2017.0744 (preprint: https://arxiv.org/abs/1605.08565). DOI confirmed via Crossref.
19. Walsh, T., Layton, T., Wanik, D., & Mellor, J. (2018). Agent based model to estimate time to restoration of storm-induced power outages. *Infrastructures*, 3(3), 33. https://doi.org/10.3390/infrastructures3030033
20. Abdelkhalek, S., & Zayed, T. (2020). Simulation-based planning of concrete bridge deck inspection with non-destructive technologies. *Automation in Construction*, 119, 103337. https://doi.org/10.1016/j.autcon.2020.103337
21. Mostafavi, A., Abraham, D., DeLaurentis, D., Sinfield, J., Kandil, A., & Queiroz, C. (2016). Agent-based simulation model for assessment of financing scenarios in highway transportation infrastructure systems. *Journal of Computing in Civil Engineering*, 30(2), 04015012. https://doi.org/10.1061/(ASCE)CP.1943-5487.0000482
22. Lee, J.-S., Filatova, T., Ligmann-Zielinska, A., Hassani-Mahmooei, B., Stonedahl, F., Lorscheid, I., Voinov, A., Polhill, J. G., Sun, Z., & Parker, D. C. (2015). The complexities of agent-based modeling output analysis. *JASSS*, 18(4), 4. https://doi.org/10.18564/jasss.2897
23. Blackman, D., & Vigna, S. (2021). Scrambled linear pseudorandom number generators. *ACM Transactions on Mathematical Software*, 47(4). https://doi.org/10.1145/3460772 (preprint: https://arxiv.org/abs/1805.01407).
24. Google OR-Tools documentation: supported languages (C++, Python, Java, .NET). https://developers.google.com/optimization/introduction/get_started (accessed 2026-12-05).
25. Ohio DOT (2023). District Highway Maintenance Research On-Call: state-of-practice review of maintenance scheduling tools. https://rosap.ntl.bts.gov/view/dot/73173/dot_73173_DS1.pdf. Grey literature: notes daily crew scheduling at DOTs is still largely manual. Title and authors not checked in detail.
