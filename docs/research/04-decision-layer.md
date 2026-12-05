# 04 — Decision layer: how to build and explain a quarterly (13-week) plan

Status: research / planning only. Nothing here is built yet.
Scope: 200 MA bridges (NBI 2025), rating history 1992–2025, element CS1–CS4, MassDOT unit bid prices, **Simulated** work orders and 7 **Simulated** crews. No LLM. TypeScript only. Engineer sign-off required.

---

## Summary

- **Use a small mixed-integer program (MILP), solved with HiGHS compiled to WebAssembly (`highs` on npm), wrapped in a propose → check → repair loop with rule-based crew agents.** This is the same pattern bridge management systems have used for decades (Pontis: Markov deterioration + mathematical programming; Golabi & Shepard 1997), shrunk to a 13-week horizon. The problem size (about 200 bridges × 2–4 candidate packages × 13 weeks, so a few thousand binaries) is well within what HiGHS handles in seconds.
- **Objective = expected risk reduction minus weighted cost and user-delay penalties, with inspection due-dates and blackouts as hard constraints.** NCHRP Report 590 (project 12-67) is the direct precedent: bridge managers want more than least-cost, so it optimises several user-weighted criteria and models the problem as a multi-choice knapsack. 23 CFR 515 requires the agency's plan to be risk-based and to manage risk "at the lowest practicable cost", which matches this framing.
- **Deterioration: a per-component annual Markov chain (one-step-down) estimated from `derived_rating_history`, converted to a quarterly drop probability.** This is the standard NBI approach (Jiang & Sinha 1989; Morcous 2006; TxDOT 0-6979). Weibull/survival models (and AASHTOWare BrM's Weibull-onset + Markov element model) are better, but they are a later upgrade. For a one-quarter horizon the current condition and element CS3/CS4 quantities matter far more than the curve shape.
- **The "back and forth" is a coordination loop, not negotiation by an LLM.** The planner proposes, each crew agent returns feasible / infeasible-with-reason / counter-offer (week, duration, cost), and the planner adds that as a constraint or a price (a light form of Lagrangian relaxation; Fisher 1981) and re-solves. It stops when no agent objects or after K rounds. Every round is logged. The pattern is the Contract Net Protocol (Smith 1980) with an optimiser as manager.
- **Explainability comes from the model itself, not a post-hoc layer.** Each package carries its score breakdown and binding constraints. "Why not X?" is answered by re-solving with X forced in and reporting the cost delta and the minimal conflicting constraints (QuickXplain, Junker 2004; solver-grounded "why-not" certificates, Khan 2026). The engineer approves or rejects each package and then the plan version. Inputs, solver version and outputs are hashed and logged.

---

## Recommended decision architecture

```
 data/bridges (read-only node:sqlite)
        │
        ▼
 ┌──────────────────────────┐
 │ 1. Condition & risk model │  per bridge/component: P(drop ≥1 rating this quarter),
 │    (deterministic TS)     │  element CS3/CS4 quantities, inspection due date,
 └────────────┬─────────────┘  consequence (ADT, detour, NHS, scour-critical…)
              ▼
 ┌──────────────────────────┐
 │ 2. Candidate generator    │  rule-based work packages per bridge:
 │    (rules, costed)        │  INSPECT (routine/special), PRESERVE (cyclical / condition-based),
 └────────────┬─────────────┘  REPAIR (CS3/CS4 elements), DEFER. Cost = unit bid price × qty.
              ▼
 ┌──────────────────────────┐        proposals          ┌───────────────────────┐
 │ 3. Planner (MILP, HiGHS)  │ ───────────────────────▶ │ 4. Crew agents (×7)    │
 │    13 weekly buckets      │ ◀─────────────────────── │    rule-based, Simulated│
 └────────────┬─────────────┘  accept / reject+reason  └───────────────────────┘
              │                / counter (week, hrs, $)
              │  repair: add cut / adjust capacity / update price, re-solve
              ▼
 ┌──────────────────────────┐
 │ 5. Explainer              │  score breakdown, binding constraints, duals (LP relax),
 │                           │  why-not re-solves, scenario diff vs baseline
 └────────────┬─────────────┘
              ▼
 ┌──────────────────────────┐
 │ 6. Engineer review        │  per-package approve / reject / pin / exclude → re-plan
 │    & sign-off (logged)    │  final plan version signed, immutable, hashed
 └──────────────────────────┘
```

Fallback: if the solver fails or times out, a **greedy ratio heuristic** (sort packages by risk reduction per dollar, place each in its earliest feasible week) produces a plan with the same explanation format. It is also the baseline shown in the "compare scenarios" view, so the engineer can see what optimisation added.

### Decision variables

- `x[p,w] ∈ {0,1}`: package `p` starts in week `w` (w = 1..13). Only created for weeks where `p` is allowed (blackouts and weather windows are applied by not creating the variable, which keeps the model small and makes "blocked by blackout" easy to explain).
- `y[p] = Σ_w x[p,w] ≤ 1`: package selected this quarter.
- `a[p,c] ∈ {0,1}`: package assigned to crew `c` (only for crews with the right skill). Can be folded into `x[p,w,c]` if crew count stays at 7.
- Optional slack `s_budget ≥ 0` with a large penalty, so the model always returns something and reports by how much the budget would be exceeded.

### Objective (maximise)

```
Σ_p Σ_w  x[p,w] · ( R_p · d_w  −  λ_cost · C_p  −  λ_delay · D_p,w )   −  M · s_budget
```

- `R_p` = risk reduction of package `p` = `P_fail(bridge) × Consequence(bridge) × effectiveness(p)`.
  - `P_fail` from the deterioration model (next section); add a term for CS4 element share.
  - `Consequence` = points from the existing transparent score (ADT, detour length, NHS, posting, scour). Reuse the app's scoring so the two views agree.
  - `effectiveness(p)` from a small table (inspection = information value only, preservation reduces drop probability, repair moves CS3/CS4 quantity to CS1/CS2).
- `d_w` = urgency discount: earlier weeks worth slightly more (e.g. `1 − 0.01·(w−1)`), so urgent work is pulled forward.
- `C_p` = cost from MassDOT unit bid prices × element quantity. Label "Simulated" where it comes from simulated work orders.
- `D_p,w` = user-delay proxy: lane closures × ADT × duration, ×2 in weeks flagged as peak/event.
- Weights `λ` are shown on screen and editable, so the engineer can run the same idea as NCHRP 590's user-specified criteria. For a proper trade-off view, use the ε-constraint method (Mavrotas 2009): maximise risk reduction subject to cost ≤ ε for 4–5 budget levels. This produces a small Pareto table ("for $X more you remove Y risk points").

Simpler alternative if weights are contested: **lexicographic**. (1) Schedule all inspections that are due (hard). (2) Maximise risk reduction within budget. (3) With risk fixed within 2%, minimise delay and cost.

### Constraints

| # | Constraint | Form | Source of data |
|---|---|---|---|
| C1 | Each package at most once | `Σ_w x[p,w] ≤ 1` | — |
| C2 | Inspections due in quarter must be scheduled before due date | `Σ_{w ≤ due} x[p,w] = 1` (hard) | NBI inspection date + frequency |
| C3 | Quarter budget | `Σ C_p·y[p] ≤ B + s_budget` | user input |
| C4 | Crew capacity per week | `Σ_p hours[p]·x[p,w',c] ≤ cap[c,w]` for every week the package is running | crews table (**Simulated**) |
| C5 | Skill match | `x[p,w,c] = 0` if crew lacks skill | crews table (**Simulated**) |
| C6 | Blackouts (holidays, events, peak traffic) | variable not created | calendar config |
| C7 | Weather windows (e.g. deck sealing, concrete, painting need temperature windows; no winter painting) | variable not created for disallowed (activity, week) | config table by activity type |
| C8 | Corridor conflict: no two closures on same route/detour in the same week | `Σ_{p ∈ corridor k} x[p,w] ≤ 1` | route/county fields |
| C9 | Precedence (inspect before repair on same bridge) | `start(repair) ≥ start(inspect) + dur` | rule |
| C10 | Engineer pins/excludes | `y[p] = 1` / `y[p] = 0` | review UI |
| C11 | Crew-agent cuts from earlier rounds | `x[p,w,c] = 0` or modified capacity | loop log |

---

## The back-and-forth loop, step by step

Model this on the Contract Net Protocol (manager announces task, contractors bid, manager awards; Smith 1980), with the planner as manager and the crew agents as contractors. Coordination by prices on shared capacity is the Lagrangian idea (Fisher 1981), but the plain cut-adding version is easier to explain and enough here.

1. **Freeze inputs.** Snapshot data version, calendar, weights, budget. Hash them. Round `r = 0`.
2. **Generate candidates** (rules) and **solve** the MILP → proposed plan `P_r`.
3. **Announce.** For each crew `c`, send its assigned packages with week and site.
4. **Crew agents check (pure functions, no LLM).** Each agent applies its rules and returns one of:
   - `ACCEPT`
   - `REJECT {reason_code, detail}`, e.g. `TRAVEL_TIME_EXCEEDED` (sites > N miles apart in one week), `EQUIPMENT_UNAVAILABLE`, `SKILL_MISMATCH`, `OVERTIME_LIMIT`.
   - `COUNTER {week', duration', cost'}`, e.g. "can do it in week 6 not 4" or "needs 3 days not 2 because of span length".
5. **Repair.** The planner turns each response into a model change:
   - REJECT → cut `x[p,w,c] = 0` (or, for a crew-wide cause, lower `cap[c,w]`).
   - COUNTER → update `dur[p]`, `C_p`, or allowed weeks for that (p, c).
   - Optional price variant: raise a penalty `π[c,w]` on overloaded crew-weeks (subgradient step), which steers the next solve away without hard-banning.
6. **Re-solve** with a **stability term**: penalise moving packages that were already accepted (`+ μ · |x_r − x_{r−1}|` on accepted items). This stops the plan from oscillating and keeps changes small and explainable.
7. **Log** round `r`: proposals, responses, cuts added, objective change, packages moved. This becomes the "negotiation transcript" in the UI.
8. **Stop** when every agent returns ACCEPT, or `r = K` (e.g. 5), or the objective changes < 0.5%. If stopping at K with open rejections, those packages are marked "unresolved", not silently dropped.
9. **Present** to the engineer: the final plan, the greedy baseline, the Pareto table, the round log.
10. **Engineer edits** (pin, exclude, move week, change weight) → go back to step 2 with those as C10 constraints. Each edit creates a new plan version.
11. **Sign-off.** The engineer approves the version. Record user, timestamp, version hash, input hash, solver name+version, objective value, and a free-text note. The approved version is read-only. Changes require a new version and a new sign-off.

All rounds are deterministic given the same inputs. Same inputs + same solver version → same plan. That matters for audit.

---

## Deterioration model choice

**Recommendation: empirical, homogeneous, one-step-down Markov chain per component (deck, superstructure, substructure, culvert), stratified by a few groups, estimated from `derived_rating_history`; converted to a quarterly probability.**

How:

1. From consecutive yearly ratings per structure, count transitions `i → i` and `i → i−1` (treat jumps up as rehab events and drop the pair; treat drops of 2+ as one step plus a flag). Join on `CURRENT_STRUCTURE_NUMBER_008`.
2. Annual stay probability `p_i = n(i→i) / n(i→·)` per rating `i` and group (e.g. material × age band). Use the percentage-prediction / count method. With 200 bridges × ~33 years the sample is thin for low ratings, so pool across groups with a minimum count and fall back to a state-wide average (shrinkage).
3. **Quarterly** drop probability for a bridge in rating `i`: `q_i = 1 − p_i^{1/4}`. This is exact for a one-step-down chain under constant hazard within the year. Avoid taking a general matrix fourth root: it can produce negative entries (the "embedding" problem). Say so in the methods note.
4. Expected rating next quarter and `P(rating ≤ 4 next quarter)` feed `P_fail` in the objective.
5. Element level: CS3/CS4 quantities are used directly for repair packages and urgency. Do not project element CS forward for one quarter. Too little changes in 13 weeks to justify a model.

Why this and not something heavier:

- It is the method most NBI deterioration work uses (Jiang & Sinha 1989; Morcous 2006; NCDOT 2014; TxDOT 0-6979). Morcous found that the Markov state-independence assumption holds at the 95% level for network-level use but may not for project-level analysis. That is acceptable here because the plan works at network level.
- Ordered probit (Madanat et al. 1995) or duration/survival models (Mishalani & Madanat 2002; AFT-Weibull semi-Markov studies on NBI decks) handle covariates and time-in-state better. They make sense as a v2 once the plan logic works.
- AASHTOWare BrM uses a Weibull function for CS1→CS2 onset and Markov for later transitions (per a 2017 BrM presentation and state recalibration studies). That is the reference if the team later wants element-level forecasting.

Honest caveat: a one-quarter horizon on annual data is a coarse projection. Present `q_i` as a ranking input, not as a calibrated probability. Never say "this bridge will fail this quarter".

---

## Explainability & sign-off

What every package shows (no LLM, all computed):

1. **Why selected.** Score breakdown: `R_p` (P_fail × consequence × effectiveness), cost, delay, and net contribution to the objective. Link to the bridge's existing points score.
2. **Why this week.** Earliest allowed week after blackouts/weather; which constraint is binding (crew capacity in week 3 full, corridor conflict with bridge Y, precedence after inspection).
3. **Why not (for unscheduled packages).** Re-solve with `y[p] = 1` forced. Report (a) the objective drop, (b) which packages get pushed out, (c) if infeasible, a minimal set of conflicting constraints (QuickXplain-style deletion filter over blackouts / capacity / budget / due-date constraints). This is the "solver-grounded" approach recommended by recent XAIP work, which found post-hoc explanations can be non-causal (Khan 2026; Fox, Long & Magazzeni 2017 for the why/why-not question set).
4. **Shadow prices.** From the LP relaxation: "one more crew-week for Crew 3 in week 5 is worth N risk points", "each extra $100k of budget is worth N risk points". Mark these as approximate (LP relaxation of an integer model).
5. **Scenario compare.** Side-by-side: optimised plan vs greedy baseline vs engineer-edited version, and the ε-constraint Pareto table. Show deltas in risk reduced, cost, delay hours, packages moved.
6. **Negotiation log.** Round-by-round table from the loop (proposal, crew response, reason code, change made).

Sign-off and audit (align with 23 CFR 515's documented, risk-based process, and NIST AI RMF 1.0's guidance to define human roles in oversight clearly; NIST RMF is voluntary and written for AI, so cite as a good-practice reference, not a requirement):

- Per-package decision: approve / reject (reason required) / pin / exclude.
- Plan-level sign-off: name, role, timestamp, plan version id, SHA-256 of inputs + model parameters + output, solver + version, note.
- Append-only log table (separate writable store, never under `data/`; the bridge DB stays read-only).
- Versions are immutable. "Edit" = new version that records its parent.
- Every crew-derived number carries the "Simulated" label in the UI and in exports.

---

## Tooling table

| Tool | What | Licence | Status (verified Dec 2026) | Fit |
|---|---|---|---|---|
| **`highs`** (highs-js, lovasoa) | HiGHS (Univ. of Edinburgh) compiled to WASM via emscripten. LP, MILP (branch-and-cut), convex QP. Takes CPLEX LP-format text. TS types included. Node + browser. Single-threaded WASM. | MIT | Active; npm version tracks HiGHS version; ~97 GitHub stars | **Primary choice.** Run in a route handler. Version tracks HiGHS, so pin it and log it for audit. |
| `@bubblyworld/highs-ts` | Another HiGHS WASM build with TS bindings | (check) | Exists on npm/jsDelivr; smaller user base | Alternative if `highs` has issues |
| `highs-solver` (opvious) | Native Node binding to HiGHS, non-blocking, claimed ~3× faster than WASM | (check) | Exists on npm | Only if solve time matters; native binary complicates deployment |
| `glpk.js` (jvail) | GLPK to WASM, JSON model interface, LP/MILP | **GPL-3.0** | Last push Dec 2023, ~109 stars | Works, but GPL and slower than HiGHS. Avoid unless licence fine. |
| `javascript-lp-solver` (JWally/jsLPSolver) | Pure JS LP/MIP solver, JSON models | Unlicense | npm 1.0.3 | Fine for the greedy-plus-small-MIP fallback or tests; weaker on larger MILPs |
| Own TS code | Markov estimation, candidate rules, crew agents, greedy heuristic, QuickXplain filter, hashing (`node:crypto`) | — | — | Write these; they are small and must be transparent |

Not recommended: CP-SAT (OR-Tools) has no maintained official JS/WASM build, and it would add a Python/C++ service, which the project rules forbid.

---

## Risks / unknowns

- **Thin data for low ratings.** 200 bridges is a small sample for transition probabilities at ratings ≤4. Pool and shrink, and show sample counts next to each probability.
- **Annual → quarterly conversion** assumes a constant hazard within the year. Inspections are typically every 24 months, so many "annual" pairs are interpolated. Check how `derived_rating_history` fills gaps before estimating.
- **Weights are political.** `λ_cost`, `λ_delay`, consequence points are value judgements. Keep them visible and editable, default to lexicographic if contested, and log the weights with each version.
- **Crew data and work orders are Simulated.** Crew-agent responses are only as real as the simulated crew table. Every crew-derived number must be labelled "Simulated".
- **Weather windows and blackout calendars** are not in `data/bridges/`. They must come from a config file the team writes. That is new, invented input, so either label it as an assumption on screen or drop it to keep within the "no invented data" rule. Needs a team decision.
- **Loop may not converge** if agents keep countering. Cap rounds, add the stability penalty, and surface unresolved items rather than hiding them.
- **Effectiveness table** (how much a preservation action cuts the drop probability) has no source in the data. Use simple, documented assumptions and label them, or limit v1 to inspection + repair of CS3/CS4 quantities, where effect is direct.
- **MassDOT TAMP specifics** (targets, risk register) not read in full: mass.gov returned 403 to the fetcher. Read the 2023 TAMP manually before quoting targets.
- **WASM solve time in a serverless route.** Expected seconds for this size, but untested. Add a time limit and the greedy fallback.

---

## References

Verified = title/authors/venue confirmed against publisher, DOI, or agency page during this research. "Located" = found the document page but did not read the full text.

Bridge management & policy

1. Golabi, K. & Shepard, R. (1997). "Pontis: A System for Maintenance Optimization and Improvement of US Bridge Networks." *Interfaces* 27(1):71–88. https://doi.org/10.1287/inte.27.1.71 — Verified (abstract).
2. Patidar, V., Labi, S., Sinha, K.C. & Thompson, P. (2007). *Multi-Objective Optimization for Bridge Management Systems.* NCHRP Report 590 (NCHRP Project 12-67), Transportation Research Board. https://nap.nationalacademies.org/catalog/23147 ; PDF https://trb.org/publications/nchrp/nchrp_rpt_590.pdf — Verified (abstract/front matter).
3. 23 CFR Part 515 — Asset Management Plans (eCFR). https://www.ecfr.gov/current/title-23/chapter-I/subchapter-F/part-515 ; final rule 81 FR 73196 (24 Oct 2016) https://www.govinfo.gov/content/pkg/FR-2016-10-24/html/2016-25117.htm — Verified (excerpts).
4. MassDOT (2023). *2023 Transportation Asset Management Plan* (update). https://www.mass.gov/doc/2023-transportation-asset-management-plan/download — Located; full text not retrieved (403).
5. FHWA (2018). *Bridge Preservation Guide: Maintaining a Resilient Infrastructure to Preserve Mobility.* https://www.fhwa.dot.gov/bridge/preservation/guide/guide.pdf (also https://rosap.ntl.bts.gov/view/dot/41105) — Located (table of contents; cyclical vs condition-based preservation).
6. FHWA (2022). *Specifications for the National Bridge Inventory* (FHWA-HIF-22-017). https://www.fhwa.dot.gov/bridge/snbi/snbi_march_2022_publication.pdf — Located.
7. NCHRP Report 806 (2015). *Guide to Cross-Asset Resource Allocation and the Impact on Transportation System Performance* (Project 08-91). https://nap.nationalacademies.org/read/22177 — Verified (bibliographic). Follow-on: NCHRP Research Report 921 (2019), https://www.nationalacademies.org/publications/25684.
8. NCHRP Report 713 (2012). *Estimating Life Expectancies of Highway Assets*, Vols. 1–2 (Project 08-71). https://www.trb.org/Main/Blurbs/167189.aspx — Verified (bibliographic). Note: this is 08-71, not 12-67.
9. Connecticut DOT. *AASHTOWare Bridge Management 5.2.3 User Manual* (sections on utility, deterioration, weights). https://portal.ct.gov/-/media/DOT/BrM523UserManualpdf.pdf — Located. BrM's Weibull-onset + Markov element model is described in a 2017 BrM presentation (https://www.eiseverywhere.com/file_uploads/71b9f7e11dda897384b74302841a9cbf_2-DeteriorationandLCCA.pdf) — Located, secondary.

Deterioration modelling

10. Jiang, Y. & Sinha, K.C. (1989). "Bridge Service Life Prediction Model Using the Markov Chain." *Transportation Research Record* 1223:24–30. — Verified via citing references only (full text not seen).
11. Madanat, S., Mishalani, R. & Wan Ibrahim, W.H. (1995). "Estimation of Infrastructure Transition Probabilities from Condition Rating Data." *J. Infrastructure Systems* 1(2):120–125. https://doi.org/10.1061/(ASCE)1076-0342(1995)1:2(120) — Verified (abstract).
12. Mishalani, R. & Madanat, S. (2002). "Computation of Infrastructure Transition Probabilities Using Stochastic Duration Models." *J. Infrastructure Systems* 8(4):139–148. https://doi.org/10.1061/(ASCE)1076-0342(2002)8:4(139) — Verified (bibliographic; page range from DOI pattern, check).
13. Morcous, G. (2006). "Performance Prediction of Bridge Deck Systems Using Markov Chains." *J. Performance of Constructed Facilities* 20(2):146–155. https://doi.org/10.1061/(ASCE)0887-3828(2006)20:2(146) — Verified (abstract).
14. NCDOT (2014). *Determination of Bridge Deterioration Models and Bridge User Costs* (Final report, project 2014-07). https://connect.ncdot.gov/projects/research/RNAProjDocs/2014-07FinalReport.pdf — Located; authors not confirmed.
15. TxDOT Research Project 0-6979, report 0-6979-1 (c. 2021). *Bridge and Culvert Deterioration Models Using National Bridge Inventory Data.* https://library.ctr.utexas.edu/hostedpdfs/utsa/0-6979-1.pdf — Located; PDF metadata lists J. Weissmann; full author list not confirmed. Uses 2-year Markov matrices raised to the n-th power.
16. "AFT–Weibull Modeling of Bridge Deck Deterioration with Optimized Censoring." *J. Bridge Engineering* (ASCE). https://doi.org/10.1061/JBENF2.BEENG-7930 — Located; authors/year not confirmed.

Optimisation, coordination, explanation

17. Fisher, M.L. (1981). "The Lagrangian Relaxation Method for Solving Integer Programming Problems." *Management Science* 27(1):1–18. https://doi.org/10.1287/mnsc.27.1.1 — Verified.
18. Smith, R.G. (1980). "The Contract Net Protocol: High-Level Communication and Control in a Distributed Problem Solver." *IEEE Trans. Computers* C-29(12):1104–1113. https://doi.org/10.1109/TC.1980.1675516 — Verified.
19. Mavrotas, G. (2009). "Effective implementation of the ε-constraint method in Multi-Objective Mathematical Programming problems." *Applied Mathematics and Computation* 213(2):455–465. https://doi.org/10.1016/j.amc.2009.03.037 — Verified.
20. Junker, U. (2004). "QUICKXPLAIN: Preferred Explanations and Relaxations for Over-Constrained Problems." *Proc. AAAI-04*, pp. 167–172. https://dblp.uni-trier.de/rec/conf/aaai/Junker04.html — Verified.
21. Fox, M., Long, D. & Magazzeni, D. (2017). "Explainable Planning." arXiv:1709.10256. https://arxiv.org/abs/1709.10256 — Verified.
22. Khan, N. (2026). "Why Not? Solver-Grounded Certificates for Explainable Mission Planning." arXiv:2603.00469. https://arxiv.org/abs/2603.00469 — Verified (abstract). Preprint, not peer-reviewed.
23. Čyras, K. et al. (2019). "Argumentation for Explainable Scheduling." arXiv:1811.05437 (AAAI-19). https://arxiv.org/abs/1811.05437 — Located; author list beyond first author not confirmed.
24. "Integrated crew organization and work zone scheduling for network-wide daily road pavement rehabilitation." *European Journal of Operational Research* (2024). https://www.sciencedirect.com/science/article/abs/pii/S0377221724006301 — Located; authors not confirmed (403). Closest precedent for joint crew + work-zone scheduling minimising cost and user travel time.

Governance

25. NIST (2023). *Artificial Intelligence Risk Management Framework (AI RMF 1.0)*, NIST AI 100-1. https://doi.org/10.6028/NIST.AI.100-1 — Verified. Voluntary; a revision is in progress.

Tooling

26. highs-js (`highs` on npm), Lovasoa et al., MIT. https://github.com/lovasoa/highs-js ; https://www.npmjs.com/package/highs — Verified (repo README).
27. HiGHS solver, University of Edinburgh. https://highs.dev — Located (referenced by highs-js).
28. glpk.js (jvail), GPL-3.0. https://github.com/jvail/glpk.js — Verified (listing).
29. jsLPSolver / `javascript-lp-solver` (JWally), Unlicense. https://github.com/JWally/jsLPSolver — Verified (listing).
