# 09 Treatment matrix: element condition to work, cost and crew

Inputs: `data/bridges/bridges.sqlite`, opened read-only with `node:sqlite`. Tables used: `derived_elements`, `derived_unit_costs`, `derived_bridges`, `simulated_work_orders` (Simulated), `simulated_crews_calendar` (Simulated).
Output: `docs/research/09-treatment-applied.csv` (707 rows, one per bridge × element × CS3/CS4).

## Summary

- 104 bridges have element data: 47 distinct elements, 1,278 rows. There are no defect elements (1000+). FHWA does not collect material defects in the national element submission (SNBIBE, p.2), so the treatment logic has to run on element CS quantities alone.
- 94 of the 104 bridges have some CS3 or CS4 quantity. That gives 707 bridge × element × CS treatment rows.
- **Indicative total: $3.36M**, but only 150 of the 707 rows (21%) could be priced. 416 rows have a pay item in an incompatible unit (element LF/SF vs pay item LB/CY/TON/LS) and 141 have no matching pay item. Treat the total as a floor, not an estimate.
- Bearings dominate the priced total: $2.36M for CS3 reset/anchor-bolt work and $0.59M for CS4 jacking, together 88%. Both prices come from one contract (Bernardston, 612159). Item 913.21 was bid on just 2 EA: engineer's estimate $1,000, low bid $2,500, average of other bids $4,285. At the engineer's estimate, CS3 bearings drop to $0.94M.
- Crew fit (Simulated calendar): 467 rows need a contractor, 180 fall within in-house bridge-crew skills, and 60 match no listed skill (mainly painting and sealers).
- Timing: in-house crews have "No deck concrete or joint work Dec 1 - Mar 31" (Simulated), which covers the whole Dec–Feb quarter. In-house deck patching and joint work therefore has to wait until April, or go to the contractor with cold-weather protection.

## Method

1. **Inventory and units.** Grouped `derived_elements` by element. Units come from FHWA SNBIBE Table 1: decks, slabs, wearing surfaces and coatings in SF; girders, pier walls, abutments, caps, joints and railings in LF; columns, piles, bearings and gusset plates in EA. Rows that carry a `PARENT_ELEMENT_NO` (510 under decks; 515/521 under steel and concrete members) are protective-system elements with their own quantities, so they are kept as separate rows and not added to the parent.
2. **Treatment per CS.** The CS logic follows FHWA Bridge Preservation Guide (2018) Appendix B: CS1 preservation or cyclic maintenance; CS2 cyclic or condition-based maintenance; CS3 condition-based maintenance, or rehab/replace when quantity makes CBM not cost-effective; CS4 rehab or replace. Element-specific action wording comes from the NJDOT Pontis Coding Guide (2003) "Feasible actions" tables, which list actions per element and CS. Example: 301 pourable seal CS2 is "Clean joint and replace seal"; 311 movable bearing CS3 is "Rehab supports or bearings; Replace unit". NJDOT uses the older CoRe element set (some elements have 5 states), so its actions were mapped to MBEI 4-state elements by family.
3. **Price.** Each treatment was matched to a pay item in `derived_unit_costs`. Unit price is the **median `low_bid_unit` across the contracts that bid the item** (1–3 contracts). Cost = CS quantity × conversion × price, computed only when the units convert exactly: SF→SY (÷9), LF→FT, EA→EA. No depth, thickness, density or weight is assumed, so SF→CY, SF→TON and LF→LB conversions were not made. Where the pay item covers only part of a treatment (removal or jacking only), the row is flagged `partial`.
4. **Crew and hours.** Treatments were mapped to `CAN_DO`/`CANNOT_DO` text in `simulated_crews_calendar` (Simulated) by district: D6 is District 6 and D1 is District 1. The nearest `WORK_TYPE` in `simulated_work_orders` was attached with its median `ACTUAL_HOURS` per work order (Simulated).
5. **Apply.** For each bridge and element, CS3 and CS4 quantities each produce one row. Rows are ranked within each bridge by indicative cost, then quantity. Bridges are ranked by summed indicative cost.

## Element inventory (104 bridges)

| No. | Element | Unit | Bridges | CS2 | CS3 | CS4 | CS3+CS4 |
|---|---|---|---|---|---|---|---|
| 12 | Reinforced concrete deck | SF | 77 | 156,141 | 22,362 | 3,075 | 25,437 |
| 15 | Prestressed concrete top flange | SF | 12 | 9,143 | 488 | 0 | 488 |
| 16 | Reinforced concrete top flange | SF | 3 | 792 | 65 | 3 | 68 |
| 28 | Steel deck, open grid | SF | 1 | 0 | 0 | 0 | 0 |
| 29 | Steel deck, concrete-filled grid | SF | 6 | 53,043 | 412 | 0 | 412 |
| 38 | Reinforced concrete slab | SF | 9 | 1,977 | 1,399 | 0 | 1,399 |
| 102 | Steel closed web/box girder | LF | 7 | 831 | 2 | 0 | 2 |
| 104 | Prestressed concrete closed web/box girder | LF | 17 | 1,275 | 266 | 27 | 293 |
| 107 | Steel open girder/beam | LF | 56 | 48,458 | 17,847 | 223 | 18,070 |
| 109 | Prestressed concrete open girder/beam | LF | 11 | 594 | 259 | 0 | 259 |
| 110 | Reinforced concrete open girder/beam | LF | 8 | 459 | 263 | 193 | 456 |
| 113 | Steel stringer | LF | 11 | 1,000 | 294 | 19 | 313 |
| 120 | Steel truss | LF | 2 | 386 | 719 | 60 | 779 |
| 144 | Reinforced concrete arch | LF | 3 | 155 | 15 | 0 | 15 |
| 152 | Steel floor beam | LF | 13 | 1,520 | 1,448 | 22 | 1,470 |
| 162 | Steel gusset plate | EA | 1 | 0 | 30 | 0 | 30 |
| 202 | Steel column | EA | 18 | 160 | 121 | 0 | 121 |
| 204 | Prestressed concrete column | EA | 4 | 5 | 4 | 0 | 4 |
| 205 | Reinforced concrete column | EA | 45 | 183 | 87 | 7 | 94 |
| 210 | Reinforced concrete pier wall | LF | 42 | 1,362 | 880 | 48 | 928 |
| 211 | Other pier wall | LF | 1 | 30 | 0 | 0 | 0 |
| 213 | Masonry pier wall | LF | 4 | 308 | 95 | 30 | 125 |
| 215 | Reinforced concrete abutment | LF | 70 | 2,681 | 1,521 | 150 | 1,671 |
| 217 | Masonry abutment | LF | 11 | 263 | 335 | 0 | 335 |
| 218 | Other abutment | LF | 2 | 1 | 86 | 0 | 86 |
| 225 | Steel pile | EA | 3 | 236 | 0 | 1 | 1 |
| 231 | Steel pier cap | LF | 10 | 952 | 1,498 | 0 | 1,498 |
| 233 | Prestressed concrete pier cap | LF | 6 | 107 | 50 | 0 | 50 |
| 234 | Reinforced concrete pier cap | LF | 59 | 2,848 | 1,291 | 98 | 1,389 |
| 300 | Strip seal expansion joint | LF | 37 | 3,733 | 1,043 | 183 | 1,226 |
| 301 | Pourable joint seal | LF | 12 | 601 | 177 | 81 | 258 |
| 302 | Compression joint seal | LF | 22 | 1,571 | 1,091 | 703 | 1,794 |
| 303 | Assembly joint with seal | LF | 26 | 1,228 | 239 | 62 | 301 |
| 304 | Open expansion joint | LF | 4 | 231 | 0 | 0 | 0 |
| 305 | Assembly joint without seal | LF | 2 | 0 | 85 | 0 | 85 |
| 306 | Other joint | LF | 10 | 768 | 169 | 0 | 169 |
| 310 | Elastomeric bearing | EA | 33 | 125 | 6 | 0 | 6 |
| 311 | Movable bearing | EA | 53 | 978 | 494 | 47 | 541 |
| 312 | Enclosed/concealed bearing | EA | 2 | 0 | 0 | 0 | 0 |
| 313 | Fixed bearing | EA | 56 | 711 | 417 | 12 | 429 |
| 314 | Pot bearing | EA | 8 | 21 | 2 | 0 | 2 |
| 316 | Other bearing | EA | 3 | 13 | 25 | 0 | 25 |
| 330 | Metal bridge railing | LF | 63 | 6,018 | 1,981 | 114 | 2,095 |
| 331 | Reinforced concrete bridge railing | LF | 73 | 6,409 | 4,000 | 122 | 4,122 |
| 510 | Wearing surface | SF | 96 | 121,497 | 33,270 | 1,690 | 34,960 |
| 515 | Steel protective coating | SF | 76 | 425,062 | 418,500 | 114,171 | 532,671 |
| 521 | Concrete protective coating | SF | 5 | 0 | 4,557 | 65 | 4,622 |

All element numbers and units match FHWA SNBIBE Table 1. Element 330 covers steel or aluminium rail.

## Pay items used (median low bid across contracts)

| Item | Description | Unit | Median low bid | Engineer est. (median) | Contracts |
|---|---|---|---|---|---|
| 127.4 | RC deck excavation (full depth) | SY | $700 | $2,510 | 2 (612159, 608634) |
| 127.41 | RC deck excavation (partial depth) | CY | $2,800 | $4,921 | 2 |
| 909.5 | Rapid setting concrete / rapid hardening cementitious repair | CY | $3,485 | $1,510 | 2 |
| 912 | Drilling and grouting dowels | EA | $110 | $75 | 1 |
| 415.2 | Pavement fine milling | SY | $15 | $10 | 3 |
| 450.601 | Superpave bridge surface course 9.5 polymer | TON | $250 | $475 | 3 |
| 482.31 | Sawing and sealing joints in asphalt pavement at bridges | FT | $45 | $50 | 1 (612184) |
| 913.21 | Anchor bolt corrective action at bearings not scheduled for replacement | EA | $2,500 | $1,000 | 1 (612159, qty 2) |
| 106.88 | Jacking and shoring | EA | $10,000 | $18,000 | 1 (612159) |
| 107.97 / 960.904 | Structural / miscellaneous steel repairs | LB | $50 / $69 | $60 / $40 | 1 each |
| 961.201 | Clean (full removal) and paint steel, Bridge B-10-018 | LS | $1,624,000 | $1,400,000 | 1 |
| 629.4 | CIP concrete median barrier, double faced | FT | $957 | $825 | 1 (612184) |
| 628.24 | Transition to bridge rail | EA | $6,000 | $6,788 | 3 |
| 953.12 | Temporary stabilization of masonry abutments | LS | $250,000 | $325,000 | 1 |

Contracts: 612184 Revere R-05-015, 612159 Bernardston B-10-001/B-10-018, 608634 Deerfield D-06-001 (all 2026).

## Treatment matrix

Crew: **In-house** = D6-BRG1/2/3 or D1-BRG1/2 ("Joints, deck patching, drains, railing, bearings cleaning, signs"). **Contractor** = D6/D1-CONTRACTOR ("structural repairs, emergency shoring, scour countermeasures"). In-house crews list "Structural steel repair, bearing replacement" as CANNOT_DO. Crew and hours are Simulated. Hours are the median `ACTUAL_HOURS` per work order of that type.

| Family (elements) | CS | Treatment | Pay item, unit price | Priced? | Crew (Simulated) | Work-order type, median hrs (Simulated) |
|---|---|---|---|---|---|---|
| Concrete deck/slab (12, 16, 38) and PS top flange (15) | 2 | Seal cracks, deck sealer or protective system | none | no | In-house | Seal deck cracks, 14.1 h |
| | 3 | Partial-depth patch | 127.41 $2,800/CY; 909.5 $3,485/CY | no (SF vs CY) | In-house ("deck patching") | Patch potholes on bridge deck, 9.1 h |
| | 4 | Full-depth repair or deck replacement | 127.4 $700/SY | partial: removal only | Contractor | Emergency shoring / temporary repair, 46.1 h |
| Steel grid deck (28, 29) | 2 | Clean, spot paint, re-weld bars | none | no | none listed | Spot-paint corroded steel, 24.4 h |
| | 3–4 | Repair or replace grid panels | none | no | Contractor | none |
| Wearing surface (510) | 2 | Crack seal, patch potholes | none (451 HMA patching is per TON) | no | In-house | Patch potholes on bridge deck, 9.1 h |
| | 3 | Mill and overlay (with membrane) | 415.2 $15/SY (+450.601 $250/TON) | partial: milling only | none listed | Patch potholes on bridge deck, 9.1 h |
| | 4 | Remove surface, repair deck, membrane and overlay | 415.2 $15/SY | partial: milling only | none listed | as above |
| Joints (300–306) | 2 | Clean and reseal | 482.31 $45/FT (pourable 301 only, asphalt-plug style) | not applied (CS2) | In-house | Reseal deck joint, 18.2 h |
| | 3 | Replace gland or seal, patch headers | none | no | In-house | Reseal deck joint, 18.2 h |
| | 4 | Replace or eliminate joint | none | no | Contractor | Reseal deck joint, 18.2 h |
| Bearings (310–316) | 2 | Clean, lubricate, paint | none | no | In-house ("bearings cleaning") | Clean and lubricate bearings, 11.4 h |
| | 3 | Reset or rehab bearing and anchor bolts | 913.21 $2,500/EA | yes | Contractor | Clean and lubricate bearings, 11.4 h |
| | 4 | Replace bearing (jack superstructure) | 106.88 $10,000/EA | partial: jacking only | Contractor ("bearing replacement" is CANNOT_DO in-house) | Emergency shoring / temporary repair, 46.1 h |
| Steel superstructure (102, 107, 113, 120, 152, 162) | 2 | Spot clean and paint | none | no | none listed (but WOs show BRG crews doing spot paint) | Spot-paint corroded steel, 24.4 h |
| | 3 | Spot blast and paint, section-loss repair | 107.97 $50/LB; 960.904 $69/LB | no (LF vs LB) | Contractor | Spot-paint corroded steel, 24.4 h |
| | 4 | Strengthen or replace member after structural review | 107.97 / 960.904 | no (LF vs LB) | Contractor | Emergency shoring / temporary repair, 46.1 h |
| Concrete superstructure (104, 109, 110, 144) | 2 | Seal cracks, patch minor spalls | none | no | Contractor | none |
| | 3 | Clean rebar, patch and seal | 909.5 $3,485/CY | no (LF vs CY) | Contractor | none |
| | 4 | Rehab or replace member | none | no | Contractor | Emergency shoring / temporary repair, 46.1 h |
| Concrete substructure (204, 205, 210, 211, 215, 218, 233, 234) | 2 | Seal cracks, patch minor spalls | none | no | Contractor | Clear vegetation from abutments and wingwalls, 6.4 h |
| | 3 | Clean rebar, dowelled patch, seal | 909.5 $3,485/CY; 912 $110/EA | no (LF/EA vs CY) | Contractor | Remove debris at piers, 8.4 h |
| | 4 | Rehab, encase or replace unit | none | no | Contractor | Emergency shoring / temporary repair, 46.1 h |
| Steel substructure (202, 225, 231) | 3–4 | Spot blast and paint, section repair | 960.904 $69/LB | no (EA/LF vs LB) | Contractor | Spot-paint corroded steel, 24.4 h |
| Masonry substructure (213, 217) | 2–3 | Repoint, grout, reset stones | none | no | none listed (2) / Contractor (3) | Clear vegetation, 6.4 h |
| | 4 | Stabilize, rehab or replace | 953.12 $250,000 LS | no (LS) | Contractor | Emergency shoring / temporary repair, 46.1 h |
| Metal railing (330) | 2–3 | Clean and coat, repair sections | none | no | In-house ("railing") | Repair guardrail / bridge railing after collision, 14.2 h |
| | 4 | Replace railing | none (628.24 transition $6,000/EA covers ends only) | no | In-house | as above |
| Concrete railing (331) | 2–3 | Seal cracks; clean rebar, patch | 909.5 (CS3) | no (LF vs CY) | In-house | as above |
| | 4 | Replace concrete barrier | 629.4 $957/FT (proxy: median barrier) | yes (proxy) | In-house | as above |
| Steel protective coating (515) | 2 | Spot or zone painting | none | no | none listed | Spot-paint corroded steel, 24.4 h |
| | 3–4 | Zone or full clean and repaint | 961.201 $1.624M LS (one bridge) | no (SF vs LS) | Contractor | Spot-paint corroded steel, 24.4 h |
| Concrete protective coating (521) | 2–4 | Reapply sealer or coating | none | no | none listed | none |

## Applied results (CS3 + CS4, indicative)

| Family | CS | Rows | Quantity | Priced rows | Indicative cost |
|---|---|---|---|---|---|
| Bearings | 3 | 73 | 944 EA | 73 | $2,360,000 |
| Bearings | 4 | 11 | 59 EA | 11 | $590,000 (jacking only) |
| Concrete deck/slab | 4 | 6 | 3,078 SF | 6 | $239,400 (removal only) |
| Concrete railing | 4 | 2 | 122 LF | 2 | $116,754 (proxy) |
| Wearing surface | 3 / 4 | 51 / 7 | 33,270 / 1,690 SF | 58 | $58,267 (milling only) |
| Steel protective coating | 3 / 4 | 49 / 41 | 418,500 / 114,171 SF | 0 | not priced |
| Steel superstructure | 3 / 4 | 64 / 18 | 20,340 / 324 LF | 0 | not priced |
| Concrete deck/slab | 3 | 48 | 23,826 SF | 0 | not priced |
| Concrete substructure | 3 / 4 | 116 / 17 | mixed LF/EA | 0 | not priced |
| Joints | 3 / 4 | 50 / 22 | 2,804 / 1,029 LF | 0 | not priced |
| Railings, masonry, other concrete, coatings | 3 / 4 | rest | | 0 | not priced |
| **Total** | | **707** | | **150** | **$3,364,421** |

**Top 15 bridges by indicative cost** (sum of priced rows only; "unpriced" counts the remaining CS3/CS4 rows on that bridge):

| # | Structure no. | Town | Carries / over | ADT | Lowest NBI | Indicative | Rows (unpriced) | Top priced treatments |
|---|---|---|---|---|---|---|---|---|
| 1 | B1623639YDOTNBI | Boston | ST 1A / Saratoga St | 86,897 | 5 | $539,210 | 16 (11) | 12 CS4 deck full-depth $233k; 311 CS4 bearing replace $210k; 331 CS4 barrier $88k |
| 2 | B160524FEDOTNBI | Boston | Bowker Int / I-90 & MBTA | 55,075 | 4 | $346,938 | 22 (15) | 313 CS3 $148k; 311 CS3 $138k; 311 CS4 $50k |
| 3 | B160564REDOTNBI | Boston | Cambridge St / I-90 & MBTA/CSX | 31,600 | 4 | $267,500 | 16 (12) | 313 CS3 $90k; 311 CS3 $88k; 311 CS4 $50k |
| 4 | B160544T2DOTNBI | Boston | Beacon St / I-90 & MBTA/CSX | 26,911 | 4 | $253,503 | 16 (13) | 311 CS3 $195k; 313 CS3 $35k; 510 CS3 mill $24k |
| 5 | C010394DNDOTNBI | Cambridge | ST 3 NB Memorial Dr / Charles River | 18,750 | 4 | $198,331 | 18 (13) | 311 CS3 $108k; 313 CS3 $85k |
| 6 | B162503D1DOTNBI | Boston | I-93/US1/ST3 / Neponset River | 169,936 | 5 | $198,022 | 19 (15) | 311 CS3 $75k; 313 CS3 $63k; 311 CS4 $60k |
| 7 | N050090A1DOTNBI | New Ashford | US 7 / Green River | 4,849 | 5 | $130,000 | 9 (7) | 311 CS4 $70k; 313 CS4 $60k |
| 8 | B160174WYDOTNBI | Boston | US 1 NB low deck / Chelsea local st | 42,492 | 4 | $115,005 | 18 (14) | 313 CS3 $55k; 316 CS3 $33k; 311 CS3 $28k |
| 9 | B160683GWDOT634 | Boston | Mystic Ave / Orange Line & MBTA | 31,293 | 5 | $110,991 | 13 (9) | 311 CS3 $58k; 313 CS3 $50k |
| 10 | C010084DMDOTNBI | Cambridge | First St / Broad Canal | 15,388 | 4 | $102,900 | 14 (11) | 313 CS3 $93k; 313 CS4 $10k |
| 11 | B160813HPDOT634 | Boston | Tremont-Arlington / Amtrak & MBTA | 30,400 | 4 | $93,740 | 18 (14) | 313 CS3 $48k; 311 CS3 $45k |
| 12 | B163604T4DOTNBI | Boston | I-90 / Muddy River | 128,567 | 5 | $90,003 | 8 (5) | 311 CS3 $45k; 313 CS3 $45k |
| 13 | B162818R8DOTNBI | Boston | I-93 BT SB4-N / Connectors D & K | 77,596 | 4 | $87,500 | 9 (8) | 311 CS3 $88k |
| 14 | B1606638DMUNNBI | Boston | Cambridge St / Orange Line & MBTA | 23,000 | 5 | $87,349 | 13 (9) | 311 CS3 $43k; 313 CS3 $43k |
| 15 | B162703D4DOTNBI | Boston | I-93/US1/ST3 / Theatre Access Rd | 177,033 | 6 | $85,000 | 9 (7) | 311 CS3 $43k; 313 CS3 $43k |

The top 15 account for $2.71M of the $3.36M total. Every one of them needs the contractor (Simulated), and 14 of the 15 are in District 6. Because the ranking follows bearing counts, it is a "what we can price" list, not a risk ranking. The decision layer should combine it with NBI ratings, ADT and detour length, and should not rank on cost alone. 28 of the 94 bridges with CS3/CS4 work have $0 priced.

## Gaps

1. **No unit price (no pay item at all):** joint gland or joint replacement (300, 302, 303, 305, 306); bearing units themselves (only jacking 106.88 and anchor bolts 913.21 exist); deck sealers and membranes; concrete coatings (521); metal bridge rail replacement (330; the 620.x guardrail items are roadside guardrail, not bridge rail); masonry repointing; grid-deck repair; new deck concrete for full-depth replacement. The three contracts are replacement jobs, so most structural work is in lump-sum items 995.01 "Bridge Structure" and 992.1 "Alteration to Bridge Structure".
2. **Unit mismatch (pay item exists, units don't convert without assumptions):** concrete patching (element SF/LF vs 127.41 / 909.5 in CY), steel repair (LF vs LB), steel painting (SF vs LS for one bridge), HMA overlay (SF vs TON), masonry stabilization (LF vs LS). A depth, weight or thickness assumption, signed off by an engineer, would unlock 416 rows.
3. **Thin price basis:** 913.21, 106.88, 482.31, 629.4, 107.97, 960.904 and 961.201 each come from a single contract, often for a small quantity. Low bid and engineer's estimate differ by up to 2.5× (913.21: $1,000 est vs $2,500 low).
4. **Skills (Simulated calendar):** no crew lists painting or coating, mill-and-overlay, sealers, or masonry repointing. Work orders show BRG crews doing "Spot-paint corroded steel" anyway. District 4 (Somerville, 5 bridges with elements) has no crew in the calendar. D1-BRG3 appears in work orders but not in the calendar.
5. **Winter window (Simulated):** in-house deck concrete and joint work is barred Dec 1–Mar 31, so the CS3 deck and joint rows assigned in-house cannot be done this quarter.
6. **No defect data (1000+)** in the element file. Treatments can't be tuned by defect type (e.g. corrosion vs cracking on 107), so the family-level default applies.
7. **Duration** is hours per work order from Simulated history, not hours per unit of quantity. No productivity rates (e.g. LF/day) are available.

## References

- FHWA, *Bridge Preservation Guide: Maintaining a Resilient Infrastructure to Preserve Mobility*, Spring 2018, Appendix B "Common Actions Based on Bridge Element Condition States". https://www.fhwa.dot.gov/bridge/preservation/guide/guide.pdf
- FHWA, *Specification for the National Bridge Inventory Bridge Elements* (SNBIBE), 2014, Table 1 (element numbers and units; defects not collected). https://www.fhwa.dot.gov/bridge/nbi/131216_a1.pdf
- NJDOT Structural Evaluation, *Pontis Coding Guide*, 2003 (element "Feasible actions" per condition state). https://nj.gov/transportation/eng/structeval/pdf/PontisCodingGuide.pdf
- AASHTO, *Manual for Bridge Element Inspection*, 1st ed. with 2015/2018 interim revisions (element definitions and condition states, as referenced by SNBIBE and the BPG; paid publication, not read directly).
- FHWA NBI Element Data 2025, Massachusetts: https://www.fhwa.dot.gov/bridge/nbi/element2025.cfm (source of `derived_elements`).
- MassDOT bid tabulations (source of `derived_unit_costs`): Revere R-05-015, Bernardston B-10-001/B-10-018, Deerfield D-06-001; see `data/bridges/SOURCES.csv`.
