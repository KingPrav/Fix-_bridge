# 06 · Bridge preservation (preventive maintenance) for the decision layer

Research date: 2026-12-05. Scope: evidence-based preservation treatments the quarterly crew scheduler can apply to the 200 MA bridges (NBI 58/59/60 ratings, element CS1–CS4 for 104 bridges, MassDOT bid unit prices).

Verification key used below:
- **[V-primary]** I read the number in the source document itself (PDF text extracted).
- **[V-secondary]** The source exists (title, authors, year and URL checked), but the number comes from an abstract, a search snippet, or another report that quotes it.
- **[Unverified]** I could not confirm it. Do not show it in the UI as fact.

---

## Summary (5 bullets)

1. **FHWA's own split is the backbone.** The FHWA *Bridge Preservation Guide* (Spring 2018, FHWA-HIF-18-022) defines preventive maintenance (PM) as two kinds of work. **Cyclical** PM runs on fixed intervals for bridges or components rated NBI 7–9 or element CS1. **Condition-based** PM responds to known defects at NBI 5–6 or CS2–3. NBI ≤ 4 or CS4 means rehabilitation or replacement, which is not preservation. [V-primary]
2. **Deck sealing is the best-supported cheap action.** Wisconsin NBI history (Bektaş et al. 2020) shows sealed decks stayed longer in each rating: +4.6 yr at GCR 8, +6.6 yr at GCR 7 and +7.6 yr at GCR 6 compared with untreated decks. The same study found that any treated deck had a lower life-cycle cost than "do nothing". Penetrating sealers cost about $0.3–1.7/ft² and are reapplied every 3–5 years. [V-primary]
3. **Thin polymer (epoxy) overlays fit good decks (NBI ≥ 7) with less than about 10% patched or delaminated area.** They last roughly 7–15 years (WisDOT; FHWA's example rule uses 10–15) and up to 18–22 years (Virginia field study). Cost is about $4–8/ft². Placed over a chloride-contaminated deck with active corrosion, they do not stop the corrosion. [V-primary]
4. **The cheapest work is cleaning, washing, joint resealing and bearing lubrication, but the evidence for it is the thinnest.** Agencies run it on 1–4 year cycles (NYSDOT: clean every 2 yr, bearings every 4 yr, seal deck every 4 yr, paint every 12 yr). Studies say washing's life benefit is mostly assumed, not measured. Oregon found once-a-month fresh-water washing cut chloride uptake by only 5%. [V-primary]
5. **Season matters in Massachusetts.** Painting needs ≥ 45 °F ambient, ≤ 85% RH and steel ≥ 5 °F above dew point. Hot-poured joint sealant needs 45–80 °F. Washing goes after the deicing season (spring and early summer), and sealers go on dry decks in late spring or summer. A January–March quarter should mostly schedule inspection follow-ups, drain and debris clearing, and emergency patching. [V-primary]

---

## Treatment table

Costs are national literature values in their source-year dollars. The app has real MassDOT bid unit prices, and **those should replace these numbers at runtime**. The figures below are fallbacks and sanity checks only.

"Life extension" means added service life for the component, or added time-in-state (TIS) where marked. Treatment life (how long the treatment lasts) is a different number and is labelled.

| Treatment | Trigger (NBI or element CS) | Life extension / treatment life | Cost range (source) | Season / temp limits | Crew skill |
|---|---|---|---|---|---|
| **Deck/superstructure washing, sweeping, drain flushing** (cyclical) | Every bridge in a deicing region, NBI ≥ 5, mainly 7–9 (FHWA Table 2 and App. A) | Benefit not measured (WSDOT/UW 2013). Oregon lab test: monthly washing cut chloride uptake 5%, daily washing 86% | About $4,600/bridge (NYSDOT 2011, state forces, incl. traffic control). 789 bridges for $1.92M in 2010 (KTC-16-22) [V-primary] | After deicing season, spring to early summer (KTC-16-22; NYSDOT "preferably early spring") | Physical labour, water truck, pressure washer (NYSDOT) |
| **Penetrating deck sealer (silane/siloxane)** (cyclical) | Concrete deck with no overlay, NBI ≥ 7. Hearn/NCHRP 14-36 limits via Iowa BDPP: delam/spall CS2 < 10%, CS3 = CS4 = 0%, no exposed rebar. Best at NBI 8–9 (WisDOT 2016) | Sealer life 3–6 yr (BDPP), 4–10 yr mean (NCHRP 20-07/234 survey). TIS gain vs untreated (WI data): +4.58 yr at GCR 8, +6.6 at GCR 7, +7.56 at GCR 6 | $0.31/ft² (WisDOT 2016). $0.56–1.67/ft² (MBPP 2011 survey in KTC-16-22). $1.35/ft² (BDPP default). $1.14/ft² (Purdue LCCA, V-secondary) | Dry deck, late spring/summer (Tabatabai 2016). Follow the product data sheet for minimum temperature | Physical labour, sprayer, shot-blast for surface prep (NYSDOT) |
| **Healer-sealer / crack sealing** (cyclical or condition-based) | Deck NBI ≥ 7 with discrete or hairline cracks. NYSDOT says sealing new decks and decks with cracks < 0.010 in. is especially important | Crack chasing 1–10 yr, minimum +5 yr at NBI > 7 and +3 yr at NBI 7 (BDPP). Healer-sealer 5–10 yr. Survey mean for crack repair 19–33 yr (NCHRP 20-07/234; wide range, treat as optimistic) | Crack sealing $5/LF (BDPP). Healer-sealer $2.50–7.50/ft² with re-treat at 5–7 yr (MBPP 2011). $3.00/ft² (BDPP) | Dry cracks. Hot-poured sealant 45–80 °F, cold silicone 55–80 °F (KTC-16-22) | Physical labour. Epoxy injection needs a trained applicator |
| **Thin polymer (epoxy) overlay** (condition-based, FHWA Table 3; also run on cycles, FHWA Table 5) | Deck NBI ≥ 7 (BDPP drops it at ≤ 6). FHWA example rule: top surface ≥ 5 with ≤ 5% defect area, bottom > 5 with ≤ 2%. Hearn limits: delam/spall CS2 < 10%, CS3/CS4 0% | Overlay life 7–15 yr, 10 yr for economics (Tabatabai 2016). FHWA example: 10–15 yr, deck GCR to 8–9. Virginia: 18–22 yr predicted. WI TIS: +5.43 yr at GCR 8 | $4.60/ft² (WisDOT 2016). $8/ft² (BDPP). Survey mean $10–17/ft² (2009, older scope) | Warm, dry deck. Kansas spec: deck and materials ≥ 60 °F (V-secondary). New concrete cured about 28 days first | Specialty contractor: shot-blast, mixing, aggregate broadcast. MDOT uses its own forces too |
| **Rigid overlays (LMC, silica-fume, low-slump/HPC)** (rehab-leaning preservation) | Deck NBI 5–6 with patching needed. FHWA puts deck patch plus overlay at "GCR + 1". MassDOT municipal guidance: if > 50% of the deck needs patching, consider deck replacement instead | Survey means: LMC 14–29 yr, low-slump 16–32 yr, HPC 16–29 yr (NCHRP 20-07/234). Virginia LMC/SFC 21–32 yr. MnDOT: protective overlay adds 10–30 yr | Survey means: LMC $18–39/ft², low-slump $13–19/ft². BDPP defaults: SFC $11, LMC $16, PCC/HPC $20 per ft² | Concrete placing and curing season (roughly Apr–Oct in MA). Multi-day lane closure | Specialty contractor: hydrodemolition or milling, concrete finishing |
| **HMA overlay with waterproofing membrane** | Deck NBI 5–7, ride-quality driven. NYSDOT replaces asphalt wearing surface every 12 yr | Survey mean 12–19 yr (NCHRP 20-07/234). WI TIS at GCR 6: HMA +8.2 yr, PMA +6.2. FHWA cyclical example: PMA every 12–15 yr | Survey mean $3.1–7.6/ft². $10/ft² (BDPP, HMA with membrane) | Paving season, warm and dry | Paving crew plus membrane installer |
| **Concrete deck patching (partial/full depth)** (condition-based) | Deck NBI ≤ 6, or delam/spall in CS2–CS3. FHWA: deck patch limits ≤ 10% top and ≤ 25% bottom, "+1" GCR | Patch lasts about 5 yr; halo-effect corrosion near patches (MDOT in KTC-16-22; FHWA guide). Sacrificial anodes slow the halo effect (V-secondary) | Half depth $18–37.50/ft², full depth $22–70/ft² (MBPP 2011). DelDOT 2009: $36.10/ft² (1–3 in.), $73.26/ft² (3 in. to full) | Rapid-set patching works year-round. Normal concrete needs above-freezing cure | Carpentry, masonry, labour (NYSDOT) |
| **Joint cleaning / seal replacement** (cyclical cleaning, condition-based seal replacement) | Joint leaking, or joint element in CS2–3. FHWA: give new seals priority where beam ends are still good. NYSDOT: repair or replace when the joint rates < 5 (NYSDOT 1–7 scale) | Strip seal 10–20 yr (60% of DOTs). Compression seal 0–10 or 10–15 yr. Poured 0–10 yr (KTC-16-22 survey). MoDOT: compression 7 yr, strip 7–10 yr (V-secondary) | Clean and reseal $46/LF (DelDOT 2009). Compression seal $63/LF, poured $37/LF, strip-seal patch/reset/clean $84/LF (FDOT 2009). Clean/seal $70–123/LF (IA/MN) | Hot-poured 45–80 °F. Compression seals installed in cooler weather (KTC-16-22) | Labour plus welding for armour or strip-seal rails (NYSDOT) |
| **Jointless conversion / link slab** | Repeated joint failure that is damaging beam ends or pier caps (CS ≥ 2 on bearings, beam ends) | Colorado LCCA: joint elimination was the lowest life-cycle-cost option (Mahmoud et al. 2018) | No verified unit cost. Use MassDOT bid items | Concrete season | Design required, then contractor. **Not a crew-scheduled task**; flag it for capital programming |
| **Bearing cleaning / lubrication** (cyclical) | Steel rocker, roller and sliding bearings, NBI 59 ≥ 5, bearing CS1–2. Reset or replace at CS3 or "frozen" | Grease expected to last 4–10 yr (KTC estimate). NYSDOT cycle 4 yr | Usually done during bridge cleaning, so no separate cost (KYTC). FDOT 2009: movable bearing clean/paint $986 each, elastomeric reset $1,274 each | Wash after the deicing season, let dry 24 h, coat within 48 h (KTC-16-22) | Labour, jacking for rehab, iron work (NYSDOT) |
| **Spot / zone painting, overcoating** (condition-based) | Steel coating element CS2–3. Spot painting only if failed area is < ~2% and the rest of the coating has ≥ 10 yr left (KTC-16-22). Overcoating only if the old paint still adheres (FHWA 1997 tech note) | Spot paint 5–10 yr, some 15+ yr. Full repaint about 20 yr. The annualized cost of spot painting is under 1/10 of a full repaint (KTC-16-22). NYSDOT full repaint cycle 12 yr | Overcoat $1–3/ft² vs full removal $5–20/ft² (FHWA 1997, old dollars). Three-coat system $10–20/ft² (KTC). Zone paint $15.82/ft² (KTC 2009, V-secondary) | Do not paint below 45 °F ambient, above 85% RH, within 5 °F of dew point, or above 95 °F (KTC-16-22) | Certified coating contractor. Lead abatement and containment on old bridges (NYSDOT, MDOT) |
| **Seal concrete superstructure/substructure** (cyclical) | Concrete substructure NBI 60 ≥ 6, hairline cracks | NYSDOT cycle 6 yr. Curb, sidewalk and fascia 5 yr | Similar to deck sealer per ft². No separate source | Dry, warm | Physical labour |
| **Channel cleaning, debris and drift removal; scour countermeasure repair** (condition-based) | NBI 61 (channel) or 113 (scour) concerns, debris at piers. FHWA Table 3 | Ohio DOT figures: debris clearing lasts 2 yr, dump-rock countermeasures 10 yr | Ohio DOT: $1,000/pier debris clean, $10k–30k per pier for rock or slab countermeasures (via KTC-16-22) | Low-water season. Waterway permits can add months to years (KTC-16-22) | Equipment operator. Countermeasure design per FHWA HEC-23 |
| **Cathodic protection / ECE** (condition-based) | Chloride-contaminated deck or substructure, NBI 5–6, where patching alone would leave halo corrosion (FHWA Table 3) | Galvanic anodes in patches: about 25–35 yr of zinc in one field study. Modelled life-cycle saving about 90% for one jetty (V-secondary, not deck-specific) | No verified deck cost | Installed with patching | Specialty corrosion contractor. **Out of scope for crew scheduling** |

---

## Cyclical schedule table

Intervals agencies actually use. FHWA Table 5 is the federal example rule for decks rated NBI 58 ≥ 7. NYSDOT's chart is the closest Northeast practice we found. MassDOT has its own bridge preservation documents, but I could not open them, so no MassDOT intervals are given.

| Activity | FHWA example (deck ≥ 7) | NYSDOT 2008 | Other | Use in sim (default) |
|---|---|---|---|---|
| Deck sweeping / washing | 1–2 yr | Clean super and deck every 2 yr (90% actually washed yearly, per KTC-16-22) | Most northern states wash yearly (WSDOT/UW 2013) | **1 yr**, Apr–Jun |
| Drain cleaning | (Table 2) | 2 yr | MnDOT/Iowa: annual flushing | **1 yr** |
| Joint cleaning | (Table 2) | Fill cracks and joints 4 yr | Midwest DOTs clean annually (MBPP 2011) | **1 yr** clean, reseal on condition |
| Crack sealing | 3–5 yr | 4 yr (bituminous). Polymer products every 10 yr | — | **4 yr** |
| Deck sealing | 3–5 yr | 4 yr | WisDOT: 3 yr if ADT ≥ 7,500, 4 yr otherwise, 5 yr if ADT < 2,500 (Tabatabai 2016). Every 3 yr if AADT ≥ 15,000 (Bektaş 2020) | **3–5 yr by ADT** |
| Polymer overlay | 8–12 yr | — | — | **10 yr** |
| PMA / asphalt wearing surface with membrane | 12–15 yr | 12 yr | — | **12 yr** |
| Bearing clean and lubricate | — | 4 yr | KTC: grease lasts 4–10 yr | **4 yr** |
| Seal substructure | — | 6 yr | — | **6 yr** |
| Seal curb, sidewalk, fascia | — | 5 yr | — | **5 yr** |
| Full repaint of steel | — | 12 yr | Spot paint 5–10 yr life | **On condition** (CS2 coating) |

---

## Evidence on effectiveness

1. **Time-in-state, from inspection data (best for our sim).** Bektaş, Albughdadi, Freeseman and Bazargani (2020), WisDOT 0092-18-03, matched Wisconsin deck treatment records to NBI history, with smaller data sets from South Dakota and Minnesota. [V-primary]
   - At GCR 8, epoxy overlays added 5.43 yr in state and sealers added 4.58 yr over untreated decks. Sealer benefit fell as AADT rose.
   - At GCR 7, PMA added 10.47 yr, HMA 7.7 yr and sealers 6.6 yr.
   - At GCR 6, HMA added 8.23 yr, sealers 7.56 yr and PMA 6.23 yr.
   - A second sealer application added about 3 yr more; a third added about 0.5 yr.
   - "Do nothing" had the highest equivalent uniform annual cost. Treating early gave lower annual cost.
   - Caveat: the study is observational, so there is a selection effect.
2. **Thin polymer overlays.** Tabatabai et al. (2016), WisDOT 0092-12-06, used lab testing plus a survey. [V-primary]
   - Overlay life is 7–15 yr, and the authors use 10 yr for economic analysis.
   - Overlays did not significantly cut corrosion in decks that already had high chloride.
   - On clean decks, periodic sealing is more cost-effective than overlays. Overlays make sense where repeat sealing would disrupt heavy traffic.
3. **Virginia field data.** Balakumaran and Weyers (2020), *J. Perform. Constr. Facil.* 34(5), studied 133 overlaid decks. They predict thin epoxy overlays will last 18–22 yr and LMC/SFC/VHE-LMC overlays 21–32 yr. Deck damage before overlaying shortens overlay life. [V-secondary: abstract]
4. **Indiana LCCA.** Bowman and Moran (2015), JTRP-2015/22, found a scheduled deck-sealing programme was the most cost-effective way to extend deck life. The modelled case sealed every 5 yr and placed an overlay at year 35. [V-secondary: abstract and quoted text; the full PDF was blocked]
5. **National DOT survey.** Krauss, Lawler and Steiner (2009), NCHRP 20-07/Task 234, report mean lives and costs for each overlay and sealer type (Table 5). They recommend sealers only while chloride at the bar is below or near threshold. If corrosion is expected within about 10 years, the advice is to remove the contaminated concrete and overlay instead. [V-primary]
6. **NCHRP 14-23 → 14-36 → Report 950.** NCHRP 14-23, "Practical Bridge Preservation Actions and Investment Strategies", was stopped after Phase II and the work moved to 14-36. That produced NCHRP Research Report 950 (Hearn, 2020), *Proposed AASHTO Guides for Bridge Preservation Actions*, with element-CS limits for each action. Those limits appear in this file via the Iowa BDPP report. [V-secondary for the 950 text itself, which onlinepubs.trb.org refused to serve.] The often-repeated figures "sealer ≈ 2 yr, patch + overlay ≈ 15 yr life extension" come from a 14-23 report, quoted by Aboutaha and Zhang (2016, UTRC-2). [V-secondary]
7. **Washing.** Soltesz (2005), ODOT SPR 304-031, found fresh-water washing removes almost no chloride already in the concrete. In the lab, monthly washing cut chloride uptake by 5%, weekly by 36% and daily by 86%. The field trial of once or twice a year washing was stopped as too infrequent to show any effect. Burgdorfer, Berman and Roeder (2013, WSDOT/TRAC) found no data quantifying washing benefits. Treat washing's value as protecting joints, bearings and steel, with deck chloride a minor effect. [V-primary]
8. **Spot painting.** KTC-16-22 estimates the annualized cost of spot painting at under 1/10 of a full repaint when the failed area is ≤ 2% and the rest of the coating is sound. FHWA (1997) puts overcoating at $1–3/ft² against $5–20/ft² for full removal, but life-cycle cost often favours full removal where deicing exposure is heavy. [V-primary]
9. **Joint elimination.** Mahmoud, Atadero et al. (2018, CDOT) found eliminating joints gave the lowest life-cycle cost. [V-secondary: abstract]

**Gaps.** No study gives a causal (matched or difference-in-differences) estimate for washing, bearing lubrication or joint resealing. Their benefit in our sim should be a modest, clearly labelled assumption.

---

## How the decision layer should use this

1. **Bucket each bridge and component by FHWA rule.**
   - min(NBI 58/59/60) of 7–9 → cyclical PM only.
   - 5–6 → condition-based PM (plus any cyclical work still due).
   - ≤ 4 → "Refer to rehab/replacement program". Not a crew task. Show it as needing attention.
   - Where element data exists (104 bridges), use CS shares instead: CS1-dominant → cyclical; CS2/CS3 within the Hearn limits → condition-based; any CS4, or CS3 above the limits → refer.
2. **Candidate generation = rules, not the LLM.**
   - Each treatment gets a `trigger(bridge)` predicate from the table above: NBI floor and ceiling, CS% limits, wearing-surface type, and steel vs concrete.
   - Cyclical tasks are due when `today − last_done ≥ interval`. There is no "last done" date in our data, so seed due-ness from the inspection year and label it as an assumption.
   - Grok explains and ranks candidates. It does not invent treatments.
3. **Benefit model for the simulation.**
   - Apply treatments as an **added time-in-state on the component's deterioration curve**, using the Bektaş 2020 deltas: sealer +4.6/+6.6/+7.6 yr at GCR 8/7/6, epoxy overlay +5.4 yr at GCR 8, PMA/HMA per the table.
   - Condition-restoring actions (patch, rigid overlay) **raise the rating by +1**, per FHWA Table 6 (patch "+1"; epoxy overlay to 8–9). Do not let PM raise a rating by more than 1.
   - Cap gains with the treatment's own life. A sealer protects for 3–6 yr and must be reapplied.
   - Any benefit from washing, bearings or joints that is not backed by data must be labelled "assumed" in the UI.
4. **Cost.** Use the MassDOT bid unit prices from `data/bridges/` first. Fall back to the literature ranges above only as a labelled "national range" for sanity checks. Never mix the two silently.
5. **Seasonal gating for a quarter.** Build a per-week weather mask.
   - No painting below 45 °F, at RH above 85%, or within 5 °F of dew point.
   - Joint sealant only at 45–80 °F.
   - Sealers and polymer overlays only on a dry deck. Use ≥ 50–60 °F as the overlay default and check the product data sheet.
   - Washing goes in the first post-deicing window (Apr–Jun).
   - In a Q1 (Jan–Mar) schedule, defer these tasks to the next quarter and say so.
6. **Crew matching.** Tag each task with a skill:
   - `labour`: washing, drains, debris, sealer, crack seal
   - `masonry`: patching
   - `iron/welding`: joints, bearings
   - `specialty contractor`: polymer or rigid overlays, painting, CP, scour countermeasures
   - Only the first three go to in-house crews. Specialty tasks become "contract package" recommendations.
   - Bundle work by bridge (FHWA and KTC both advise doing washing, bearings, joints and drains in the same visit) and by route, to cut mobilisation and traffic control.
7. **Prioritisation inside the budget.** FHWA says rules do not settle priority. Rank by:
   - (a) years of service life gained per dollar
   - (b) preventing a drop across the 7→6 or 5→4 threshold (Good/Fair/Poor reporting under 23 CFR 490)
   - (c) deck area or traffic exposure
   - Show the ranking factors next to each recommendation, and end every recommendation with the engineer sign-off control (CLAUDE.md).
8. **Labelling.** Every treatment benefit in the UI or an agent answer should cite its source row. Anything modelled (time-in-state gains, assumed washing benefit) is labelled as modelled. Anything from `simulated_*` tables is labelled "Simulated".

---

## References

1. FHWA. *Bridge Preservation Guide: Maintaining a Resilient Infrastructure to Preserve Mobility.* Spring 2018. FHWA-HIF-18-022. https://www.fhwa.dot.gov/bridge/preservation/guide/guide.pdf **[V-primary]** (definitions; Tables 2, 3, 5, 6; App. A/B)
2. Hearn, G. *Proposed AASHTO Guides for Bridge Preservation Actions.* NCHRP Research Report 950 (Project 14-36), TRB, 2020. https://www.trb.org/Main/Blurbs/181532.aspx ; App. B: https://onlinepubs.trb.org/onlinepubs/nchrp/nchrp_rpt_950AppendixB.pdf **[V-secondary]** (the site blocked the full text; its CS limits are quoted in ref 3)
3. Wiss, Janney, Elstner Associates & Hanson Professional Services. *Bridge Deck Preservation Portal – Phase 1 Final Report.* FHWA / Iowa DOT, Feb 25, 2020. https://iowadot.gov/media/4723/download?inline= **[V-primary]** (App. B: unit costs, life extensions, Hearn CS thresholds)
4. Krauss, P.D., Lawler, J.S., Steiner, K.A. *Guidelines for Selection of Bridge Deck Overlays, Sealers and Treatments.* NCHRP 20-07 Task 234, May 2009. https://www.tsp2.org/library-tsp2/uploads/698/FINAL_NCHRP_Guidelines_20-07_Task234_WJE__Comments_5-19-09.pdf **[V-primary]**
5. Tabatabai, H., Sobolev, K., Ghorbanpoor, A., Nabizadeh, A., Lee, C.-W., Lind, M. *Evaluation of Thin Polymer Overlays for Bridge Decks.* WisDOT 0092-12-06, July 2016. https://wisconsindot.gov/documents2/research/12-06-2nd-final-report.pdf **[V-primary]**
6. Bektaş, B., Albughdadi, A., Freeseman, K., Bazargani, B. *Protocols for Concrete Bridge Deck Protections and Treatments.* WisDOT 0092-18-03, Aug 2020. https://wisconsindot.gov/documents2/research/0092-18-03-final-report.pdf **[V-primary]**
7. Meade, B., Wells, D., Palle, S., Hopwood II, T. *A Programmatic Approach to Long-Term Bridge Preventive Maintenance.* KTC-16-22/SPR15-504-1F, Kentucky Transportation Center, April 2016. DOI 10.13023/KTC.RR.2016.22. https://rosap.ntl.bts.gov/view/dot/32728 **[V-primary]**
8. Hopwood II, T., Fairchild, J., Meade, B.W., Palle, S. *Preventive Maintenance Program for Bridges.* KTC-15-07/SPR11-424-1F, July 2015. https://rosap.ntl.bts.gov/view/dot/29554 **[V-secondary]**
9. NYSDOT Office of Transportation Maintenance. *Fundamentals of Bridge Maintenance and Inspection.* Sept 2008. https://www.tsp2.org/library-tsp2/uploads/47/Fundamentals_of_Bridge_Maintenance_and_Inspection1.pdf **[V-primary]** (PM Activities chart p. 64; note that NYSDOT uses its own 1–7 rating scale)
10. MnDOT Bridge Office. *Fiscal Year 2016 through 2020 Bridge Preservation and Improvement Guidelines.* 2015. https://www.dot.state.mn.us/bridge/pdf/bridge-preservation-and-improvement-guidelines-2016-2020.pdf **[V-primary]**
11. Bowman, M.D., Moran, L.M. *Bridge Preservation Treatments and Best Practices.* FHWA/IN/JTRP-2015/22, Purdue JTRP, Oct 2015. DOI 10.5703/1288284316007. https://docs.lib.purdue.edu/jtrp/1639 **[V-secondary]** (the full PDF returned 403)
12. Balakumaran, S.S.G., Weyers, R.E. "Service Life Performance of Preventive and Rehabilitative Overlays on Virginia Bridge Decks: An Observational Study." *J. Perform. Constr. Facil.* 34(5), 2020. DOI 10.1061/(ASCE)CF.1943-5509.0001472 **[V-secondary]**
13. Soltesz, S. *Washing Bridges to Reduce Chloride.* ODOT SPR 304-031, July 2005. https://www.oregon.gov/odot/Programs/ResearchDocuments/WashingBridges.pdf **[V-primary]**
14. Burgdorfer, R., Berman, J.W., Roeder, C.W. *Standard Practice for Washing and Cleaning Concrete Bridge Decks and Substructure Bridge Seats including Bridge Bearings and Expansion Joints.* WA-RD 811.2, WSDOT/TRAC, Dec 2013. https://depts.washington.edu/trac/bulkdisk/pdf/811.2.pdf **[V-primary]**
15. FHWA. *Bridge Coatings Technical Note: Overcoating (Maintenance Painting).* Jan 1997. https://www.fhwa.dot.gov/publications/research/infrastructure/structures/bridge/overct.cfm **[V-primary]**
16. Mahmoud, H., Atadero, R.A., Rager, K., Smith, A.L.H. *Joint Removal Implications: Thermal Analysis and Life-Cycle Cost.* Colorado DOT / CSU, April 2018. https://rosap.ntl.bts.gov/view/dot/35493 **[V-secondary]**
17. FHWA. *Bridge Scour and Stream Instability Countermeasures (HEC-23), 3rd ed.* FHWA-NHI-09-111/112, Sept 2009. https://www.fhwa.dot.gov/engineering/hydraulics/pubs/09111/ **[V-secondary]** (existence and edition confirmed; content not used for numbers)
18. FHWA. *Prioritizing Preservation for Locally Owned Bridges.* FHWA-HIF-22-046, June 2022. https://www.fhwa.dot.gov/bridge/preservation/docs/hif22046.pdf **[V-primary]** (title and date only)
19. Aboutaha, R., Zhang, H. *The Economy of Preventive Maintenance of Concrete Bridges.* UTRC Region 2, March 2016. https://rosap.ntl.bts.gov/view/dot/36858 **[V-secondary]** (source of the quoted NCHRP 14-23 figures)
20. AASHTO TSP-2 Bridge Preservation / Northeast Bridge Preservation Partnership (NEBPP). https://tsp2bridge.pavementpreservation.org/northeast-nebpp/ ; FHWA TSP-2 brief: https://www.fhwa.dot.gov/preservation/tsp2brief.cfm **[V-secondary]** (TSP-2 added bridges in Oct 2008; the NEBPP 2025 meeting was in Worcester, MA)
21. MassDOT. *Bridge Preservation Project Requirements.* https://www.mass.gov/doc/bridge-preservation-project-requirements/download ; *Municipal Small Bridge Program – Design Requirements for Bridge Preservation Projects.* https://www.mass.gov/doc/municipal-small-bridge-program-design-requirements-for-bridge-preservation-projects/download **[V-secondary]** (mass.gov blocked the download; the "> 50% patching → deck replacement" rule is from the search snippet only)
22. FHWA. *Bridge Preservation Research Roadmap.* FHWA-HRT-24-011, Jan 2024. https://rosap.ntl.bts.gov/view/dot/73506 **[V-secondary]**

**[Unverified], not used:**
- The claim that a December 2024 FHWA report (FHWA-HRT-25-009) gives TPO +7–15 yr and PMA +10–15 yr (the site returned 403).
- Vendor joint-cost ranges.
- A TarmacView CP figure attributed to NYSDOT.
- Market-report epoxy costs.
