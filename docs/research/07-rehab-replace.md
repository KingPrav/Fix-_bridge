# 07: Repair, rehabilitation and replacement strategies

Status: research only. Feeds the decision layer in `04-decision-layer.md`.
Scope: per-bridge choice between maintain / repair / rehabilitate / replace for the 200 MA bridges (39 Poor), and how to sequence that work over a quarter and beyond.

How to read the tags: **[V]** means I opened the source and checked the claim against its text. **[V-s]** means the source exists and the claim matches its catalogue record or abstract, but I did not read the full text. **[A]** is a planning assumption of ours with no source behind it; the UI should show it as an editable default, not as a fact. Where the data already has the number, the column is named (for example `DECK_AREA`, `ADT_029`).

---

## Summary

1. **Use preservation-first, not worst-first.** FHWA's Bridge Preservation Guide (2018) calls a "worst-first" programme that only replaces Poor bridges "inefficient and cost-prohibitive in the long term". FHWA's life-cycle planning guide (2017) uses worst-first only as a baseline, and cites MnDOT's TAMP analysis, where strategies that mixed preservation and rehabilitation beat worst-first on cost for both pavements and bridges [V]. 23 CFR 515 requires NHS bridge plans to include life-cycle planning and a risk-based approach [V-s]. The decision layer should therefore fund cheap Fair-bridge preservation alongside Poor-bridge rehab and replacement, and stop ranking only by lowest rating.
2. **Pick the action from the condition band, then confirm it with cost.** FHWA's mapping is NBI 7–9 → cyclical preservation, NBI 5–6 → condition-based maintenance, NBI ≤4 → rehabilitation or replacement. For elements: CS3 → repair, or rehab once the CS3 quantity makes patching uneconomic; CS4 → rehab or replace [V]. Inside the ≤4 band, choose rehab or replace by life-cycle cost: replace when rehab is not cost-effective.
3. **The FHWA cost data gives a direct rule of thumb for Massachusetts.** FHWA's 2025 Bridge Replacement Unit Costs page uses **$1,306/ft² (NHS) and $981/ft² (non-NHS)** for Massachusetts, against national averages of $393 and $410/ft². It costs rehabilitation at **68% of replacement** [V]. MA unit costs are among the highest in the country, so road-user cost and closure time count for more here.
4. **ABC turns closure time into savings.** MassDOT's I-93 "Fast 14" project in Medford replaced 14 superstructures over 10 weekend closures of about 55 hours each (June–August 2011). FHWA's final report estimates the conventional schedule at 48 months against roughly 9 months for this one, with about $136M in user-cost savings on a $91.0M project [V]. FHWA's EDC programme says slide-in and prefabricated replacements can be done within 48–72 hours of closure [V].
5. **The app can compute a defensible LCCA from fields it already has:** `DECK_AREA` × FHWA MA unit cost gives agency cost; `ADT_029` × `DETOUR_KILOS_019` × closure days gives road-user cost; scour code and posting status set the risk inputs. Discount with an explicit real rate and compare alternatives by EUAC (equivalent uniform annual cost). The parameters follow NCHRP Report 483 (Hawk 2003) and FHWA-HOP-12-005 (work-zone road-user cost) [V-s].

---

## 1. Decision rules (condition / risk → action)

All rules are deterministic and can be explained in one sentence each. The first matching row wins (rows are in priority order). Field names come from `DERIVED_bridges.csv` / `DERIVED_elements.csv`.

| # | Condition / risk trigger (data fields) | Action class | Interim measure | Basis |
|---|---|---|---|---|
| R1 | `OPEN_CLOSED_POSTED_041` = K (closed), or any of items 58/59/60 ≤ 2, or `SCOUR_CRITICAL_113` ∈ {0,1} | **Replace** (or major rehab if failure is local). Top of queue | Keep closed; detour signing | Coding Guide: rating 2 "bridge may have to be closed until corrective action"; 113 = 1 means "failure of piers/abutments is imminent… closed" [V] |
| R2 | `SCOUR_CRITICAL_113` = 2 | **Scour countermeasure now** (riprap or other HEC-23 measure), then reassess | Plan of Action: flood monitoring, closure triggers | Coding Guide 113 = 2: "Immediate action is required to provide scour countermeasures" [V]; HEC-18 (2012) adds Plans of Action [V-s]; HEC-23 design [V-s] |
| R3 | `SCOUR_CRITICAL_113` = 3 | Countermeasure or foundation retrofit, programmed. If rehab/replace is already due, fold it into that project | Plan of Action plus post-flood inspection | Coding Guide [V]; HEC-18/HEC-23 [V-s] |
| R4 | Load rating shows posting needed (`OPEN_CLOSED_POSTED_041` = P/R, or `OPERATING_RATING_064` below legal loads) | Strengthen (rehab) or replace, by LCCA | **Post within 30 days** of the rating. `D` = open only because of temporary shoring | 23 CFR 650.313: posting "as soon as possible but not later than 30 days" [V-s]; Coding Guide item 41 codes [V] |
| R5 | Lowest of 58/59/60 ≤ 4 (Poor) **and** superstructure or substructure ≤ 4 | **Rehab vs replace by LCCA** (§4). Replace if rehab EUAC ≥ replace EUAC, if rehab cost > ~68% of replacement *and* remaining life is short, or if geometry/capacity is also substandard (NBI work code 31) | Post/shore if needed (R4) | FHWA BPG App. A [V]; FHWA 68% rehab ratio [V]; Coding Guide item 75 codes 31/35 [V] |
| R6 | Deck (58) ≤ 4 with superstructure and substructure ≥ 5 | **Deck replacement** (code 37) if deck NBI ≤ 4 and > 30% surface deterioration and soffit ≤ 3 / > 30% soffit deterioration. Otherwise **deep/structural overlay** (code 36) | HMA cap without membrane only as a 1–3 yr holding action | Michigan deck matrix reproduced in FHWA LCP guide (2017) [V]; NCHRP 20-07/234: deck-replacement trigger 25–50% deterioration or NBI 3–5 depending on state [V] |
| R7 | Deck 5–7 with 2–35% distress (spalls + patches + delaminations) | Patch plus overlay (polymer, LMC/HPC, or HMA with membrane), chosen by chloride and ASR data | n/a | NCHRP 20-07/234 selection table [V]; MnDOT 2007-14: "repair is preferable to redecking if repair can elevate a deteriorated deck to an acceptable rating" [V] |
| R8 | Any element in CS3 above a small share of quantity, or CS4 present (`CS3_POOR`, `CS4_SEVERE`) | Element repair: joint replacement, bearing restoration, steel member repair, concrete patch, painting | n/a | FHWA BPG Table 3 and App. B [V] |
| R9 | Component 5–6, elements mostly CS2 | **Condition-based preservation**: joint seals, spot/zone paint, deck patch + sealer, substructure patch, scour countermeasure repair | n/a | FHWA BPG Table 3 [V] |
| R10 | All components ≥ 7, elements mostly CS1 | **Cyclical preservation**: washing (1–2 yr), deck sealing (4–5 yr), thin polymer overlay (8–12 yr), joint cleaning | n/a | FHWA BPG Table 2 [V]; WisDOT frequencies quoted in FHWA LCP guide [V] |
| R11 | `SCOUR_CRITICAL_113` = 4 | Protect exposed foundations: riprap or repair at the next channel or substructure project | n/a | Coding Guide 113 = 4 [V] |

Sequencing rules for a quarter (follow from the table and from `04-decision-layer.md`):
- Safety tier first (R1–R4: closed, scour 0–2, posting overdue), then Poor-bridge rehab/replace starts (R5–R6), then preservation (R7–R10), which the solver should treat as cheap and high value per dollar.
- **Bundle by district and by work type**. MassDOT already does this for deck replacements and steel repairs (District 5 bundle, 8 bridges at 6 locations, its first low-bid design-build) [V-s].
- A replacement planned within about 10 years should get minimum repairs only. NCHRP 20-07/234: if replacement is "programmed within the next 10 years or so, it makes economic sense to perform only minimum repair" [V].

Current data profile (from `DERIVED_bridges.csv`, 200 bridges): 39 Poor (lowest rating 4: 33; 3: 2; 2: 4). Posting codes: A 166, P 16, K 6, D 6, R 4, B 1, E 1. Scour codes: N 125, 8 33, **4 23**, 5 13, 7 5, 9 1 (no 0–3). NBI proposed work: 35 rehab 74, 33 widening 61, 31 replacement 37, 38 other 11.

---

## 2. Technique table

Durations are on-site work time for one typical short/medium-span MA bridge. Sourced figures are tagged; the rest are **[A]** defaults the engineer can edit. Cost basis points either to a published range or to the 2026 MassDOT bid items in `DERIVED_unit_costs.csv` (low-bid unit price; Bernardston B-10-001 = contract 612159, Deerfield D-06-001 = 608634, Revere R-05-015 = 612184).

| Component | Technique | Trigger | Typical duration | Cost basis | Closure impact |
|---|---|---|---|---|---|
| Deck | Cleaning, sealing, crack sealing | NBI 7–9 / CS1–2; cyclical | < 24 h install [V]; sealer life 1–20 yr (mean 4–10) [V] | $0.33–15/ft² (mean $3–5), 2008 survey [V] | Lane closure, off-peak |
| Deck | Thin polymer (epoxy) overlay | NBI 5–7, distress 2–5% | < 24 h [V]; life 1–35 yr (mean 9–18) [V] | $3–60/ft² (mean $10–17) [V] | Lane/night closures |
| Deck | Partial-depth repair + overlay (LMC/HPC/low-slump) | Distress 2–35%, NBI ≥ 4, soffit ≥ 5 | LMC 1–3 days per stage, HPC > 3 days [V]; 2–6 weeks per stage [A] | LMC $18–39/ft² mean; HPC $17–25 [V]. MA bid: partial-depth deck excavation **$2,000–3,600/CY** (612159, 608634) | Staged lane closures |
| Deck | HMA overlay with membrane | Holding treatment, deck NBI 4–5 | > 3 days [V]; life 3–40 yr (mean 12–19) [V] | $1.5–23.5/ft² (mean $3–8) [V] | Lane closures |
| Deck | Full-depth repair (localised) | Holes / full-depth spalls, soffit distress | 1–3 weeks [A] | MA bid: full-depth deck excavation **$600–800/SY** (612159, 608634) | Lane closure; shoring possible |
| Deck | Deck replacement (CIP or precast panels) | Deck NBI ≤ 4 and > 30% surface + soffit deterioration | > 3 days [V]; CIP staged 3–6 months, precast panels on weekend closures [A] | $15–100/ft² (mean $43–53), 2008 [V]. MA bid: deck demolition LS $519,000 (612159) | Staged or full closure; ABC candidate |
| Superstructure (steel) | Section-loss repair (bolted plates, beam-end repair, encasement) | Section loss at beam ends (leaking joints), load rating reduced | 1–4 weeks per span [A] | MA bid: structural steel repairs **$50/LB** (612159), misc. steel repairs **$69/LB** (608634), jacking and shoring **$10,000/EA** (612159) | Lane closure, sometimes temporary shoring |
| Superstructure (steel) | Heat straightening / cold bending | Impact or fire distortion | Days–weeks [A] | Per FHWA-HIF-23-003 procedures [V-s] | Short lane closures |
| Superstructure (steel) | Clean and repaint (full removal) | Coating CS3+ | Season-long [A] | MA bid: LS **$1,624,000** for one bridge (612159) | Containment; lane closures |
| Superstructure (concrete) | Externally bonded FRP flexure/shear strengthening | Rating factor < 1 with sound concrete | Weeks [A] | Design per NCHRP 655 / AASHTO guide spec [V-s]; FHWA-HIF-18-041 [V] | Mostly under-bridge work |
| Superstructure (prestressed) | Patch, strand splice, internal PT, FRP or steel sleeve | Impact damage, spalls, exposed or broken strands | Weeks [A] | Per NCHRP 280 (1985); 20-07/307 update [V-s] | Lane closure under bridge |
| Substructure | Concrete patch, encasement, pile jackets/wraps, CP | Spalls / exposed rebar (CS2–3) | 1–6 weeks [A] | MA bid: rapid-setting concrete **$1,970–5,000/CY** (612159, 608634) | Usually none on deck |
| Bearings | Restoration (clean, lubricate, reset) or replacement | Bearing CS3+, frozen bearing | Per bearing line 1–2 weeks [A] | MA bid: jacking & shoring $10,000/EA; anchor-bolt corrective action $2,500/EA (612159) | Short closures during jacking |
| Joints | Seal replacement / joint replacement / elimination (link slab) | Leaking joint (main driver of beam-end corrosion) | Seal < 1 week; replacement 1–3 weeks per stage [A] | Joint seal replacement every ~10 yr (WisDOT) [V]; NCHRP Syn. 319 [V-s] | Lane closures |
| Channel / scour | Riprap, countermeasure install/repair | Scour 2–4; channel 61 ≤ 4 | Weeks; in-water work windows [A] | MA bid: bridge riprap **$85/TON**, dumped riprap **$120–160/TON** (612159, 608634) | Usually none |
| Whole bridge | Superstructure replacement on existing substructure | Super ≤ 4, sub ≥ 5 | ABC: one 55-h weekend per span set (I-93) [V] | Rehab costed at 68% of replacement [V] | Weekend closures |
| Whole bridge | Full replacement | R1/R5 | Conventional: months to years (I-93 conventional estimate 48 months for 14 bridges) [V] | MA **$1,306/ft² NHS, $981/ft² non-NHS** [V] | Long staged closure or detour; ABC candidate |
| Interim | Load posting | Rating factor < 1 for legal loads | Within 30 days [V-s] | Signs only | Trucks detour |
| Interim | Temporary shoring | Local member failure | Days [A] | MA bid: temporary shoring $5,500/EA; timber shoring removal LS $36,000 (612159) | Bridge stays open as item 41 = D |

Notes:
- The 2008 $/ft² figures (NCHRP 20-07/234) are national survey ranges, and very wide. Use them only to rank options, never as MA estimates. The MA bid items are real 2026 prices but cover only three contracts.
- FHWA's 2025 MA unit costs exclude mobilisation, demolition, right-of-way, utilities and contingencies [V-s]. Add a contingency factor [A] when the app shows total project cost.

---

## 3. Accelerated Bridge Construction (ABC)

**What it is.** FHWA's ABC manual (Culmo, FHWA-HIF-12-013, 2011) covers prefabricated bridge elements and systems (PBES), foundation and wall elements, rapid embankment, structural placement methods and fast-track contracting [V-s]. Every Day Counts round 2 promoted three ABC technologies: PBES, slide-in bridge construction (SIBC) and GRS-IBS [V].

**Methods and closure time.**
- *PBES* (precast deck panels, decked beams, modular superstructure units, precast caps/abutments): most work moves off site. EDC says DOTs "can replace bridges within 48 to 72 hours" [V].
- *Slide-in*: the new superstructure is built on temporary supports next to the old one while traffic keeps using the existing bridge. Closures "typically last 48 to 72 hours". FHWA says SIBC is competitive with conventional construction on first cost, but it needs right-of-way beside the bridge [V-s].
- *SPMT* (self-propelled modular transporters): the bridge is built off site and driven into place. FHWA-HIF-07-022 (2007) covers selection criteria, costs and contracting [V-s]. The FHWA SIBC material cites a Denver I-70 move of a 2,400-ton bridge over 800 ft in 50 hours [V-s].
- *GRS-IBS* (geosynthetic reinforced soil, integrated bridge system) for short single spans. EDC claims it is 25–60% more cost-effective than conventional construction [V]. This is a good fit for Small Bridge Program spans (10–20 ft) [A].

**Why it pays: road-user cost.** FHWA-HOP-12-005 (Mallela & Sadasivam, 2011) defines work-zone road-user cost as monetised delay, vehicle operating cost, crash cost and emissions. It also shows how to use these costs to choose between maintenance-of-traffic options and accelerated delivery [V-s]. The FHWA ABC manual treats total project cost as construction cost plus road-user cost [V-s].

**MassDOT evidence: I-93 Fast 14, Medford (2011).** 14 bridge superstructures on I-93 were replaced by design-build with prefabricated modular steel units over 10 weekends (June 3 to Aug 15, 2011). Each closure ran about 55 hours (Friday 8 p.m. to Monday 5 a.m.), with a crossover keeping traffic moving [V]. Substructures were repaired, not replaced [V]. Final-report figures: project $91.0M (news coverage says $98M), conventional estimate 48 months, finished 39 months sooner, about 550 hours of motorist impact, $1.75M construction savings, **~$136M total user-cost savings** compared with staged cast-in-place construction. A $1M Highways for LIFE grant supported the project [V].

**When the app should flag an ABC candidate** [A, derived from the sources above]: replace or superstructure-replace action **and** (high `ADT_029` **or** long `DETOUR_KILOS_019` **or** `STRAHNET_HIGHWAY_100`/NHS) **and** user cost of a conventional closure > a set share of construction cost. Show both options with their road-user cost so the engineer can see the trade-off.

---

## 4. LCCA the app can compute

Follows the structure of NCHRP Report 483 (agency + user + risk costs, discounted over an analysis period, with salvage) and FHWA's LCCA practice [V-s]. Every input below is a data field or an editable default.

**Per alternative *a*** (do-minimum, repair, rehab, replace, replace-ABC), over an analysis period *T* years at real discount rate *r*:

```
PV_a = Σ_{t=0..T}  [ A_{a,t} + U_{a,t} + R_{a,t} ] / (1+r)^t  −  S_{a,T} / (1+r)^T

EUAC_a = PV_a × r / (1 − (1+r)^−T)        // use when service lives differ
```

- **Agency cost A**
  - Replacement: `A_rep = DECK_AREA_m2 × 10.764 × UC_MA × (1 + contingency)`, where `UC_MA` = $1,306/ft² if `HIGHWAY_SYSTEM_104` = 1 (NHS), else $981/ft² (FHWA 2025) [V].
  - Rehab: `A_rehab = 0.68 × A_rep` (FHWA's working ratio) [V], or build it bottom-up from bid items × element quantities (`CS3_POOR + CS4_SEVERE` × unit price) once the item-to-element mapping exists.
  - Future preservation: treatment cost × cycle from the technique table (e.g., overlay every 15 yr [A]).
- **User cost U** (only while the work affects traffic; FHWA-HOP-12-005 structure) [V-s]:
  ```
  U = D_closure × ADT × [ (detour_km × VOC_per_km) + (detour_km / v_detour) × VOT × occupancy ]
      × (truck share adjustment from PERCENT_ADT_TRUCK_109)
  ```
  `D_closure` comes from the technique table (ABC: about 2.3 days per weekend; conventional: months). `ADT_029` and `DETOUR_KILOS_019` are in the data. Take VOT, VOC and occupancy from the current USDOT BCA Guidance (2025 update, revised May 2025). The specific dollar values are **not verified here**, so load them as config, not constants.
- **Risk cost R** (NCHRP 483 treats vulnerability as an expected cost) [V-s]: `R_t = P(failure or closure in year t) × (A_rep + U_full_closure)`. Use `P` from the Markov deterioration model in `04-decision-layer.md` (probability of dropping to rating ≤ 2), plus a scour term when item 113 ∈ {2,3,4}. The scour probabilities are [A] and must be labelled as estimates.
- **Salvage S**: linear remaining life, `S = A × (remaining_life / service_life)`.
- **Service lives** (editable defaults): new deck 27–32 yr mean (2008 survey, range 15–50) [V]; overlays per technique table [V]; new bridge 75 yr [A] (AASHTO LRFD design life; not checked here).
- **Discount rate.** OMB rescinded the 2023 A-94 (2.0% real) in April 2025 (M-25-23) and reinstated the 1992 version, which is commonly cited as 7% real [V-s]. USDOT's BCA guidance changed its discount rates in May 2025 to follow. **Show results at 2%, 3.1% and 7% real** and let the engineer pick. The rate changes the answer: low rates favour replacement and preservation, high rates favour cheap deferral.
- **Decision.** Choose the alternative with the lowest EUAC, subject to condition and safety constraints (R1–R4 always met). Report the margin between the best and second-best alternative. If it is under ~10% [A], mark the bridge as "close call: engineer judgement".

**Network level (TAMP style).** Run the per-bridge choice inside the quarterly MILP (`04-decision-layer.md`). Also run a worst-first scenario as a comparison baseline, as FHWA's LCP guide recommends, so the UI can show what preservation-first saves [V].

---

## 5. Massachusetts context

- **Unit costs.** FHWA 2025: MA had 501 Poor bridges (214 NHS, 287 non-NHS) on 5.12M ft² of deck. The estimated replacement cost is about $6.21B at $1,306/ft² (NHS) and $981/ft² (non-NHS). Each figure is a 3-year average (NHS yearly averages 607, 2,605 and 706). For comparison: CT $796/$731, RI $896/$970, NH $460/$873, NY $866/$506 [V]. The 2,605 spike makes the MA figure volatile. Show the national average as a sensitivity check.
- **Accelerated Bridge Program (2008, ~$3B).** The ABP-eligible structurally deficient count went from 543 (2008) to 432 (Oct 2016), beating its < 450 goal [V-s]. I-93 Fast 14 was part of it [V].
- **Current delivery model: bundles + design-build.** Recent MassDOT board items include the Newton–Weston I-90/I-95 bridge bundle (~$318.8M design-build, 2023) and the District 5 bundle (deck replacements and steel repairs on 8 bridges at 6 locations, MassDOT's first low-bid design-build). They also include Andover/Lawrence (2023), Chelmsford–Lowell (2024), and I-495 Merrimack (~$337.6M, 2025) [V-s]. Funding combines BIL Bridge Formula money (~$1.1B) and $1.25B of state bonding under the Next Generation Bridge Program [V-s]. A 2023 MassDOT update says that with over 10% of bridges structurally deficient, MA is out of compliance with the federal minimum condition requirement [V-s]. That makes NHS Poor deck area a hard target for the decision layer.
- **Municipal Small Bridge Program** (`data/bridges/rules/DERIVED_small_bridge_program.md`, checked against MMA/BRPC coverage). It covers town-owned bridges with **10–20 ft spans**, usually not eligible for federal aid. Phase 1 pays for design and permitting up to **$100,000**; Phase 2 pays for construction up to **$500,000**. Priority goes to bridges most in need, including structurally deficient or load-posted ones. It is 100% state-funded: $95M over five years from the 2021 bond bill. Applications now go through Grant Central [V-s]. App rule: if owner = town and `MAX_SPAN_LEN_MT_048` is about 3.0–6.1 m, show "Small Bridge Program eligible". Flag when the replacement estimate exceeds the $500k cap, and suggest GRS-IBS or precast box/culvert replacement [A].
- **MassDOT research on steel beam ends.** MassDOT has funded load-rating procedures for deteriorated steel beam ends, which is the usual failure mode under leaking joints [V-s]. This supports ranking joint replacement highly in R8.

---

## 6. Gaps and cautions

- No verified MA-specific duration data per intervention; durations marked [A] should be replaced with MassDOT schedule templates (`data/bridges/templates/PUBLIC_massdot_schedule_templates`) when the decision layer is built.
- I could not read the full text of NCHRP 483 (download failed) or the MassDOT 2023 TAMP (mass.gov returned 403). Their specific default values and MA treatment triggers are not included. Item-level details from those two sources are unverified.
- The 68% rehab/replace ratio is an FHWA national estimating convention, not a decision threshold. No federal "65% rule" exists (searched, none found).
- Anything the app draws from `SIMULATED_*` files (crews, work orders) must keep the "Simulated" label when combined with these rules.

---

## References

1. FHWA. *Bridge Preservation Guide: Maintaining a Resilient Infrastructure to Preserve Mobility*. FHWA-HIF-18-022, Spring 2018. https://www.fhwa.dot.gov/bridge/preservation/guide/guide.pdf [V]
2. FHWA Office of Asset Management. *Using a Life Cycle Planning Process to Support Asset Management*. November 2017. https://www.fhwa.dot.gov/asset/pubs/life_cycle_planning.pdf [V]
3. 23 CFR Part 515, Asset Management Plans (final rule 81 FR 73196, Oct 24, 2016; effective Oct 2, 2017). https://www.ecfr.gov/current/title-23/chapter-I/subchapter-F/part-515 [V-s]
4. Hawk, H. *Bridge Life-Cycle Cost Analysis*. NCHRP Report 483, TRB, 2003 (NCHRP Project 12-43). https://onlinepubs.trb.org/onlinepubs/nchrp/nchrp_rpt_483.pdf [V-s]
5. FHWA Office of Asset Management. *Life-Cycle Cost Analysis Primer*. FHWA-IF-02-047, August 2002. https://rosap.ntl.bts.gov/view/dot/39695 [V-s]
6. Patidar, V., Labi, S., Sinha, K.C., Thompson, P.D. *Multi-Objective Optimization for Bridge Management Systems*. NCHRP Report 590, TRB, 2007. https://nap.nationalacademies.org/catalog/23147 [V-s]
7. FHWA. *Bridge Replacement Unit Costs 2025*. https://www.fhwa.dot.gov/bridge/nbi/sd2025.cfm (method: https://www.fhwa.dot.gov/bridge/nbi/uc_explain.cfm) [V]
8. Krauss, P.D., Lawler, J.S., Steiner, K.A. (WJE). *Guidelines for Selection of Bridge Deck Overlays, Sealers and Treatments*. NCHRP Project 20-07, Task 234, Nov 15, 2008. https://deldot.gov/Business/drc/pdfs/bridge/relatedLinks/nchrp_report_20_07_task_234.pdf [V]
9. Minnesota DOT. *Repair or Replace Concrete Bridge Decks? Methods to Select the Lowest Cost Alternative*. Technical Summary 2007-14TS (2008), for Schultz et al., Report 2007-14, *Determining Economic Strategies for Repair and Replacement of Low Slump Overlays of Bridge Decks* (May 2007). https://mdl.mndot.gov/_flysystem/fedora/2023-02/200714ts.pdf [V]
10. Russell, H.G. *Concrete Bridge Deck Performance*. NCHRP Synthesis 333, TRB, 2004. https://doi.org/10.17226/17608 [V-s]
11. Chajes, M., Rollins, T., Dai, H., Murphy, T. *Report on Techniques for Bridge Strengthening: Main Report*. FHWA-HIF-18-041, April 2019. https://www.fhwa.dot.gov/bridge/pubs/hif18041.pdf [V]
12. Zureick, A.-H., et al. *Recommended Guide Specification for the Design of Externally Bonded FRP Systems for Repair and Strengthening of Concrete Bridge Elements*. NCHRP Report 655, TRB, 2010. https://www.nap.edu/catalog/14401 [V-s]
13. Shanafelt, G.O., Horn, W.B. *Guidelines for Evaluation and Repair of Prestressed Concrete Bridge Members*. NCHRP Report 280, TRB, 1985. Update guide: NCHRP 20-07(307) final report, https://onlinepubs.trb.org/onlinepubs/nchrp/docs/NCHRP20-07(307)_FR.pdf [V-s]
14. FHWA. *Manual for Heat Straightening, Heat Curving and Cold Bending of Bridge Components*. FHWA-HIF-23-003, March 2023 (supersedes Avent 2008 guide). https://www.fhwa.dot.gov/bridge/pubs/hif23003.pdf [V-s]
15. Purvis, R.L. *Bridge Deck Joint Performance*. NCHRP Synthesis 319, TRB, 2003. https://trid.trb.org/view/663848 [V-s]
16. Lagasse, P.F., Clopper, P.E., Pagán-Ortiz, J.E., Zevenbergen, L.W., Arneson, L.A., Schall, J.D., Girard, L.G. *Bridge Scour and Stream Instability Countermeasures*, HEC-23, 3rd ed., FHWA-NHI-09-111/112, Sept 2009. https://www.fhwa.dot.gov/engineering/hydraulics/pubs/09111/ [V-s]
17. FHWA. *Evaluating Scour at Bridges*, HEC-18, 5th ed., FHWA-HIF-12-003, April 2012. https://rosap.ntl.bts.gov/view/dot/42053 [V-s]
18. 23 CFR 650.313, Inspection procedures (NBIS; final rule 87 FR 27396, May 6, 2022). https://www.ecfr.gov/current/title-23/chapter-I/subchapter-G/part-650/subpart-C/section-650.313 [V-s]
19. FHWA. *Recording and Coding Guide for the Structure Inventory and Appraisal of the Nation's Bridges*, 1995 (items 41, 75, 113). Local copy: `data/bridges/rules/PUBLIC_massdot_inspection_handbook/fhwa_nbi_coding_guide_1995.pdf` [V]
20. Culmo, M.P. *Accelerated Bridge Construction: Experience in Design, Fabrication and Erection of Prefabricated Bridge Elements and Systems*. FHWA-HIF-12-013, Nov 2011. https://www.fhwa.dot.gov/bridge/abc/docs/abcmanual.pdf [V-s]
21. FHWA. Every Day Counts (EDC-2): Accelerated Bridge Construction. https://www.fhwa.dot.gov/innovation/everydaycounts/edc-2/abc.cfm [V]; Slide-In Bridge Construction resources, https://www.fhwa.dot.gov/construction/sibc/ [V-s]
22. FHWA. *Manual on Use of Self-Propelled Modular Transporters to Remove and Replace Bridges*. FHWA-HIF-07-022, June 2007. https://www.fhwa.dot.gov/bridge/pubs/07022/chap00.cfm [V-s]
23. Mallela, J., Sadasivam, S., Ullman, J. (ARA). *Massachusetts Demonstration Project: Reconstruction of Fourteen Bridges on I-93 in Medford Using Accelerated Bridge Construction Techniques*. FHWA Highways for LIFE final report, Oct 2014. https://rosap.ntl.bts.gov/view/dot/54360 ; https://www.fhwa.dot.gov/hfl/projects/ma_abc_i93_medford.pdf [V (abstract and figures via ROSAP record)]
24. FHWA. "Fast 14: Accelerating Bridge Replacements in Massachusetts." *Focus*, FHWA-HRT-12-007, Oct 2011. https://www.fhwa.dot.gov/publications/focus/11oct/11oct01.cfm [V]
25. Mallela, J., Sadasivam, S. *Work Zone Road User Costs: Concepts and Applications*. FHWA-HOP-12-005, Dec 2011. https://ops.fhwa.dot.gov/wz/resources/publications/fhwahop12005/ [V-s]
26. OMB. M-25-23, *Rescission and Reinstatement of Circular No. A-94*, April 2025. https://www.whitehouse.gov/wp-content/uploads/2025/02/M-25-23-Rescission-and-Reinstatement-of-Circular-No.-A-94.pdf ; 2023 Circular A-94 (2.0%/3.1% rates), https://www.whitehouse.gov/wp-content/uploads/2023/11/CircularA-94.pdf [V-s]
27. USDOT. *Benefit-Cost Analysis Guidance for Discretionary Grant Programs* (2025 update; revised May 2025). https://www.transportation.gov/office-policy/transportation-policy/benefit-cost-analysis-guidance [V-s; dollar values not extracted]
28. MassDOT. Accelerated Bridge Program (ABP) update. https://www.mass.gov/info-details/accelerated-bridge-program-abp-update [V-s]
29. MassDOT Board/CPC staff summaries: Newton–Weston I-90/I-95 bridge bundle (Mar 15, 2023); District 5 bridge bundle (Jul 19, 2023); Chelmsford–Lowell bridge bundle (Jun 18, 2024). https://www.mass.gov/doc/staff-summary-for-the-newton-weston-i-90i-95-bridge-bundle-replacement-and-rehabilitation-contract-presented-to-the-board-on-march-15-2023/download ; https://www.mass.gov/doc/district-5-bridge-bundle-presentation-to-the-board-july-19-2023/download [V-s]
30. MassDOT. Municipal Small Bridge Program. https://www.mass.gov/municipal-small-bridge-program ; MMA, "MassDOT relaunches Municipal Small Bridge Program with additional $95M", https://mma.org/massdot-relaunches-municipal-small-bridge-program-with-additional-95m [V-s]
31. MassDOT-funded research: *Development of Load Rating Procedures for Deteriorated Steel Beam Ends*. https://www.mass.gov/doc/development-of-load-rating-procedures-for-deteriorated-steel-beam-end/download [V-s]
32. Project data: `data/bridges/DERIVED_unit_costs.csv` (MassDOT 2026 bid tabulations, contracts 612159, 608634, 612184), `DERIVED_bridges.csv`, `rules/DERIVED_small_bridge_program.md`.
