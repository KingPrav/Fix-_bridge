# 08 · What practitioners and professional bodies say works

Scope: guidance from agencies and professional organisations, plus practitioner lessons learned, for a quarterly repair and maintenance scheduling layer covering 200 Massachusetts bridges. Academic preservation and rehab papers are covered in other notes.

Researched 2026-12-05. Every source below was opened or confirmed through a search index entry. The **Verified** column in the References says how. Reddit could not be fetched (the site blocks automated access) and search engines returned no indexed r/civilengineering or r/StructuralEngineering threads on these topics, so **no Reddit claims are made here**. Eng-Tips pages return HTTP 403 to the fetcher, so only thread titles seen in the search index are listed, and their content is not used as evidence.

---

## Summary

1. **Agencies say to balance preservation with fixing the worst bridges, but most still fix the worst first.** In a 2021 GAO review, four of five states put poor bridges first. In FHWA's 2022 survey of local owners, every follow-up interviewee was still working worst-first, and one said there was "no culture of preservation" [R5, R6]. MassDOT itself reports that about half of state maintenance spending goes on reactive bridge repairs and now runs a two-part strategy: replace or rehab poor bridges, and expand preservation [R20, R21].
2. **Joints are the most-cited failure point.** Leaking joints carry salt water onto bearings, beam ends, seats and pier caps. FHWA LTBP focus groups, the FHWA corrosion peer exchange, TxDOT, NSBA and a MassDOT-funded joint study all make this point [R3, R7, R12, R13, R24].
3. **Cyclical work comes with published intervals, and condition-based work comes with triggers.** Examples: flush every year (spring, after salting), clean bearings every 4 years, seal decks every 4–5 years while the deck rating is above 5, and reseal poured joints every 5–8 years. Once roughly 15–20% of the deck area is deteriorated, patching and sealing stop paying off and an overlay is the right call [R7, R8, R9].
4. **The data plumbing is where tools break down.** Maintenance work orders often live outside the bridge management system, crews often leave out the bridge ID, and states keep asking how much life a treatment actually buys [R3b, R16, R17].
5. **Massachusetts is a high-need state.** It has the oldest bridge inventory in the US. The 2026 ASCE state report card gave its bridges a D+, with 9.4% of bridges poor, 459 load-posted and 44 closed. MassDOT estimates it needs about $1B a year for 7–10 years [R18]. The Accelerated Bridge Program (2008–2016) brought structurally deficient (SD) bridges below its 450 target, but the backlog came back [R22, R23].

---

## Organisations

| Organisation | Current guidance / programme | URL | Relevance to our decision layer |
|---|---|---|---|
| FHWA Office of Bridges & Structures, Bridge Preservation | *Bridge Preservation Guide* (Spring 2018). It defines preservation as cyclical plus condition-based work. The programme page also lists the Service Life Design Reference Guide (2022), a Preservation Research Roadmap (2024), NHI courses 130106–130108, and TRB AKH14 | https://www.fhwa.dot.gov/bridge/preservation/ | Gives us the vocabulary for action types (cyclical, condition-based, rehab, replace) |
| FHWA Bridge Preservation Expert Task Group (BPETG) | Strategic Plan FY2025–2030 with three goals: share cost-effective preservation practice, foster innovation, and manage risk and resilience. Partners include AASHTO T-9 and T-18. It also publishes pocket guides on bridge cleaning, coatings and thin polymer overlays | https://www.fhwa.dot.gov/bridge/preservation/bpetg/bridge_preservation_expert_task_group_strategic_plan_FY2025_2030.pdf | Pocket guides are checklists aimed at crews, a good model for task cards |
| FHWA LTBP programme / InfoBridge | *High Priority Bridge Performance Issues* (FHWA-HRT-14-052, 2014): focus groups with 14 states. Decks take more than half of maintenance spend, joints have short lives, and states want evidence on the value of sealing | https://www.fhwa.dot.gov/publications/research/infrastructure/structures/ltbp/14052/004.cfm | Backs ranking deck and joint work highly, and shows what engineers want a tool to answer |
| FHWA corrosion peer exchange (in response to GAO) | FHWA-HIF-23-064 (Aug 2023): state deck-sealing intervals and triggers, spring washing, joint power-wash and reseal, link slabs | https://www.fhwa.dot.gov/bridge/preservation/docs/hif23064.pdf | Source for concrete trigger rules (see the rules-of-thumb section) |
| AASHTO Committee on Bridges and Structures, T-9 Bridge Preservation | Reviewed the AASHTO *Guide to Bridge Preservation* and the *Bridge Deck Preservation* guide from NCHRP 14-36. The general guide was approved by the committee for 2021 publication | https://www.aspirebridge.com/magazine/2021Spring/Perspective-GuidesToPreservationOfHighwayBridges.pdf | Gives national weight to a preservation-first rule set |
| AASHTO TSP·2 Bridge Preservation and the **Northeast Bridge Preservation Partnership (NEBPP)** | Regional practitioner forum that includes Massachusetts. The 2025 annual meeting was in Worcester, MA (8–10 Sep). It featured the MassDOT Bridge Preservation Program (A. Bedard), state panels on preservation and maintenance operations management (RI, PA, CT, NY, VT, MD, NH, NJ, ME, DE), in-house repairs (NHDOT), deck preservation, and "Steps to establishing a bridge preservation program" | https://www.pavementpreservation.org/wp-content/uploads/meetings/2025_NEBPP_Agenda.pdf · https://tsp2bridge.pavementpreservation.org/ | Closest peer network to MassDOT. Session topics match our modules: in-house crews, deck work, asset management |
| TRB standing committees | AKH14: Management, Maintenance and Preservation of Bridges and Structures. Older committee codes (AHD30 and others) have been consolidated | https://www.nationalacademies.org/committees/AKH14 | Research pipeline. Not directly needed for v1 |
| ASCE Infrastructure Report Card | National 2025: bridges graded C. Massachusetts 2026 (first state card, BSCES): bridges graded D+ | https://infrastructurereportcard.org/state-item/massachusetts | Context numbers for the dashboard header |
| ARTBA Bridge Report | 2025 MA state profile built from the June 2025 NBI download | https://artbabridgereport.org/state/profile/MA | SD counts and the most-travelled SD bridges (useful for checking our 200) |
| GAO | GAO-21-104249 (2021): states move toward preservation but lack evidence on when each corrosion practice works. Four of five states studied go worst-first | https://www.gao.gov/products/gao-21-104249 | Warns us not to over-claim treatment benefits |
| NSBA (AISC) | Steel bridge durability: eliminate deck joints where possible, prefer elastomeric bearings. In-depth guidance is in Steel Bridge Design Handbook Vol. 19. *Page returned 403; summary comes from the search index* | https://www.aisc.org/nsba/design-and-estimation-resources/corrosion-protection-and-durability-resources/steel-bridge-durability-and-preservation/ | Steel bridges: rank beam-end and bearing protection under joints highly |
| ICRI | Guideline 310.1R-2008 (surface preparation for repair of corrosion-damaged concrete): undercut bars, remove concrete until the bars are free of corrosion products | https://icri.ce21.com/item/3101r2008-english-pdf-guideline-surface-preparation-repair-deteriorated-concrete-resulting-reinforcing-steel-corrosion-342512 | Explains why patch tasks take longer than the deck area suggests. Use it for crew-hour estimates |
| PIARC (World Road Association) | TC 4.4 *Prioritisation of bridge rehabilitation works* (2012, survey of 19 countries). TC D.3 work on design for inspection and maintenance | https://www.piarc.org/en/order-library/18342-en-Prioritisation%20of%20bridge%20rehabilitation%20works | International precedent for network-level ranking. Full text is paywalled and was not read |
| UK National Highways (DMRB) | CS 450 *Inspection of highway structures* (2020): risk-based intervals for principal inspections. **CIRIA bridge maintenance guidance was not found or verified** | https://www.bridgeforum.org/guidance/dmrb-cs-450-inspection-of-highway-structures/ | Supports risk-based rather than fixed-interval revisits |
| Japan MLIT | After the 2012 Sasago tunnel collapse: mandatory close visual inspection every 5 years, four soundness categories, a stated policy shift to preventive maintenance. Many category III/IV bridges were still waiting for repair years later | https://www.mlit.go.jp/road/road_e/s3_maintenance.html | Shows that inspecting more does not fix anything without repair capacity, which matters for crew scheduling |
| MassDOT Highway Division | Bridge Program Update to the Board (28 Feb 2024): about $2.8B extra from BIL plus Next Generation Bridge. Two-part strategy (backlog replacements and expanded preservation). District "systematic bridge preservation/maintenance" contracts. VUEworks work orders managed by district bridge sections | https://www.mass.gov/doc/bridge-program-update-presented-to-the-massdot-board-on-february-28-2024/download | Our users' own policy. The decision layer should follow the same two parts |
| MassDOT Accelerated Bridge Program (2008–2016) | About $3B over 8 years. SD target was fewer than 450. Prefabrication and "Fast 14" (14 I-93 bridges in 10 weekends) | https://www.mass.gov/accelerated-bridge-program-abp | Lesson: bundling and accelerated construction work, but the backlog returns without steady preservation |

---

## Practitioner themes

| Theme | Evidence | Implication for the decision layer |
|---|---|---|
| **Fix or reseal the joints first** | LTBP focus groups: joints have short service lives, are hard to monitor, and are often left failed for a while, which lets salt reach bearings, seats and beam ends [R3]. FHWA peer exchange: states power-wash and reseal joints, and some replace them with link slabs [R7]. Roads & Bridges practitioner column: treat joints as the top preventive priority and replace them before they fail completely [R14]. Corrosion consultant write-up (KTA): most strip-seal underperformance comes from missing routine maintenance [R13]. MassDOT/UMass *Better Bridge Joint Technology* (2016) interviewed all six MassDOT districts and found joint performance varies widely within and between states [R24] | Raise priority on any bridge where joint condition is poor **and** the elements under it (bearings, beam ends, caps) are still fair or better. A cheap joint job protects expensive elements. Show this as the stated reason |
| **Water and salt are the enemy, so flush and clean** | Peer-exchange states wash decks every spring after salting, and wash under joints and on caps and seats [R7]. FHWA webinar (VDOT preferred cycles): clean the bridge every year, wash seats and beam ends every 2 years [R9]. Most common local-agency preservation actions: cleaning joints and drains [R6]. Washing over water needs environmental permits and timing windows (WSDOT, VDOT) [R9] | Put a cyclical "spring flush" block in Q2 for every bridge. Flag bridges over waterways for a permit lead time |
| **Seal decks while they are still good** | Seal-deck rules: IL every 4 years if deck rating > 5; IN, MI, MN, OH every 5 years [R7]. Illinois research found routine deck sealing cost-effective (search-index summary). Silanes are the most widely used sealer (Michigan CEW 2024) [R10]. States still ask how much life sealing really adds [R3b] | Deck sealing should be **eligible only for decks rated 6 or above** and be due about every 5 years. Do not schedule it on poor decks |
| **Know when patching stops working** | Once deterioration covers more than about 15–20% of the deck area, sealers and patching no longer protect the deck and states overlay it instead. Patches get galvanic anodes to stop halo corrosion [R7] | Use the deck-damage percentage to switch the recommendation from patch/seal to overlay or rehab, and route the job to a contractor rather than an in-house crew |
| **Avoid worst-first, but do not ignore it** | GAO: four of five states go worst-first [R5]. FHWA local-bridge survey: all follow-up interviewees go worst-first, with little preservation culture [R6]. SCDOT best-practice study recommends a "balanced mix" that keeps good and fair bridges where they are while prioritising poor-bridge replacement [R15]. Michigan sets aside about 30% of local bridge funds for preventive maintenance, up to 50% in some regions [R6] | Split the quarterly budget or crew hours into a **preservation share (about 30%, editable)** and a **poor/critical share**. Show both lists. Never let preservation crowd out safety-critical repairs |
| **Who does the work: in-house crews or contracts** | Local agencies use in-house forces for simple, locally funded work and contractors when federal funds or complexity are involved. They also bundle similar jobs into larger contracts [R6]. SCDOT praises district crews able to do major repairs, and outsourcing of specialty bridges [R15]. MassDOT bundles work as district "systematic preservation" contracts and design-build bridge bundles (D5) [R21, R25]. NEBPP 2025 had a session on in-house vertical and overhead repairs (NHDOT) [R25] | Tag each recommended action as `in-house` or `contract`. Group contract actions by district and treatment into suggested bundles |
| **Seasonal and work-zone limits shape the schedule** | MassDOT standard calendars: winter weather restriction 1 Dec–15 Mar, no HMA paving 15 Nov–1 Apr, holiday-week restrictions, no lane restrictions at peak hours on many projects [R26] | Hard-block concrete and overlay work and lane closures over winter in the Q1/Q4 scheduler. Winter is for inspection, drainage clearing and emergency repairs |
| **Inspections must turn into work orders** | One element of the Michigan/Indiana framework is putting repair and maintenance recommendations into inspection reports [R6]. Montana restricts BrM work candidates to maintenance-level repairs crews can close out [R16]. MassDOT VUEworks creates bridge work orders from an identified need [R21b] | Each recommendation should link back to the inspection finding behind it, and it needs a closable status |
| **Design out the problem at rehab time** | NSBA: eliminate deck joints. Roads & Bridges: move joints off the bridge. Peer-exchange states design new bridges with few or no joints [R7, R12, R14] | When a bridge reaches rehab, suggest joint elimination (link slab or integral abutment) as an option for the engineer to consider. Do not schedule it as maintenance |

Eng-Tips thread titles found in the search index (content not fetchable, so not used as evidence): "Drainable Expansion Joints" (qid=520265, Jan 2024), "Bridge deck underside repairs" (491481), "Emergency bridge deck repair" (130376), "Repairing an elastomeric bearing" (372121).

---

## Tools and dashboards: what users complain about

- **The maintenance system and the bridge management system don't talk to each other.** Alabama, Ohio, Utah and Texas all reported unlinked systems, and Caltrans's work system leaves out traffic-control costs [R3b]. NHDOT notes that repair records are not standardised the way element data is (search-index summary of an NHDOT study).
- **Work orders are missing the bridge ID.** Georgia DOT's 2026 study had to match work orders to bridges spatially and wrote a Daily Work Report pocket guide to fix crew entry [R17].
- **No evidence on treatment benefit.** States repeatedly ask how much life a deck seal or overlay buys and want tools to track whether repairs worked [R3b]. GAO makes the same point [R5].
- **BMS outputs are used for display, not long-term analysis.** A National Academies survey of 24 agencies found BMS use focuses on current and near-term information (search-index summary; the page was blocked by Akamai).
- **AASHTOWare BrM quirks.** Work candidates whose dates have passed clutter the analysis (2019 AASHTOWare task-force priority list) [R16b]. States such as Montana limit candidates to crew-level work to keep the list usable [R16].
- **MassDOT tooling:** VUEworks (GIS-based enterprise asset management) for district bridge work orders [R21b]. No public user complaints were found.

Implication: our app should (a) key every action on `STRUCTURE_NUMBER_008`, (b) record completion against the same key so its effect can be checked at the next inspection, (c) show its reasoning in plain fields rather than a black-box score, and (d) keep an overdue-but-unscheduled list instead of silently dropping expired candidates.

---

## Massachusetts context numbers

| Metric | Value | Source / year |
|---|---|---|
| Total bridges (NBI) | 5,311 | ASCE MA report card 2026; ARTBA 2025 |
| Average bridge age | 65 years; oldest inventory in the US (as of 2024) | ASCE MA 2026 |
| Condition by count | 24.3% good / 66.3% fair / 9.4% poor | ASCE MA 2026 |
| Load-posted / closed | 459 posted, 44 closed. Closures up 27% and postings up 4% over a decade | ASCE MA 2026 |
| ASCE grade, bridges | **D+** (MA, 2026). National bridges grade **C** (2025) | ASCE |
| SD bridges (ARTBA 2025) | **501 (9.4%)** on the MA profile page, up from 456 in 2021. 11.4% of deck area. *A search summary of the same site quoted 470 (9.0%), and the profile's ranking table also shows 9.0%. Treat this as roughly 470–501 and cite the profile* | ARTBA 2025, NBI download 24 Jun 2025 |
| Bridges needing repair (ARTBA) | 4,998, est. $39.3B (profile page). *An older ARTBA state PDF reported 4,901 / $15.3B* | ARTBA 2025 |
| Most-travelled SD bridges | e.g. Rte 3 over Union St rotary (Norfolk, about 204k ADT); I-93 over I-95/Rte 128 (Middlesex, about 201k ADT) | ARTBA 2025 |
| MassDOT funding need | About $1B a year for 7–10 years | ASCE MA 2026 citing MassDOT |
| Added bridge funding | About $2.8B (BIL Bridge Formula $1.1B, Next Gen Bridge $1.25B, plus programmed STIP) | MassDOT Board, Feb 2024 |
| Reactive share | About 50% of state maintenance spend goes on reactive bridge repairs | MassDOT 2024 Asset Mgmt Performance Update (*search-index text; PDF returned 403*) |
| ABP outcome | SD (MassHighway + DCR) cut to 432 by 30 Sep 2016, about 20% down, beating the <450 goal (*mass.gov page 403; figures from search index*). AP/CBS 2013 mid-programme: 543 → 463 | MassDOT ABP page; CBS Boston 2013 |
| Seasonal restrictions | Winter weather 1 Dec–15 Mar; HMA 15 Nov–1 Apr | MassDOT Controls Guidelines Attachment A (Rev 3, Mar 2024) |

---

## What the app should adopt (rules of thumb)

1. **Two lists every quarter.** A *poor/critical* list (safety, posting, closures, critical findings) and a *preservation* list (good and fair bridges). Default preservation share is about 30% of crew hours or budget, editable, as in Michigan's practice [R6].
2. **Safety overrides everything.** Critical findings and load-posting issues go to the top regardless of the preservation share [R15].
3. **Joint rule.** Joint condition poor and supported elements (bearings, beam ends, caps, seats) still fair or better → high-priority preservation action: clean, reseal or replace the joint, with the reason "protects downstream elements" [R3, R7].
4. **Spring flush.** Schedule a deck, joint and drain flush plus a beam-end and seat wash after the salting season (late March to May) for every bridge, with a permit flag for bridges over water [R7, R9].
5. **Deck seal gate.** Seal only if deck rating is 6 or above and the last seal was 5 or more years ago (Illinois uses 4) [R7, R8].
6. **Patch-versus-overlay switch.** Deck deterioration of about 15–20% or more of the area: recommend an overlay or rehab (contract), not patching [R7].
7. **Cyclical intervals as defaults** (each editable): flush 1 yr; seats and beam ends 2 yr; bearings clean and lube 4 yr; poured joint reseal 5–8 yr; compression seal replace about 10 yr; deck seal 5–10 yr; crack seal 3–5 yr [R8, R9].
8. **Season blocks.** No concrete, overlay or HMA work and minimal lane closures from 1 Dec to 15 Mar (MassDOT calendars). Use winter for inspection follow-ups, drain clearing and emergency repairs [R26].
9. **Crew fit.** Tag each action `in-house` (cleaning, sealing, small patches, bearing lubrication) or `contract` (overlays, joint replacement, painting, structural), and suggest district bundles for contract work [R6, R15].
10. **Traceability.** Every recommendation cites the inspection item or condition that triggered it and is closed against the same structure number. The engineer sign-off (project rule) is logged with the action [R6, R17].
11. **Be honest about evidence.** Show treatment benefits as ranges or "practice-based", not exact years of life added. GAO and the LTBP states say the evidence is thin [R3b, R5].

---

## References

| # | Title | Org | Year | URL | Verified |
|---|---|---|---|---|---|
| R1 | Bridge Preservation (programme page) | FHWA | current | https://www.fhwa.dot.gov/bridge/preservation/ | Fetched |
| R2 | Bridge Preservation Guide | FHWA | 2018 | https://www.fhwa.dot.gov/bridge/preservation/guide/guide.pdf | Landing page fetched; PDF content not read |
| R3 | LTBP High Priority Bridge Performance Issues, Ch. 4 Summary of Findings (FHWA-HRT-14-052) | FHWA LTBP | 2014 | https://www.fhwa.dot.gov/publications/research/infrastructure/structures/ltbp/14052/004.cfm | Fetched |
| R3b | Same report, Appendix B Focus Group Summaries | FHWA LTBP | 2014 | https://www.fhwa.dot.gov/publications/research/infrastructure/structures/ltbp/14052/007.cfm | Fetched |
| R4 | BPETG Strategic Plan FY2025–2030 | FHWA / BPETG | 2025 | https://www.fhwa.dot.gov/bridge/preservation/bpetg/bridge_preservation_expert_task_group_strategic_plan_FY2025_2030.pdf | PDF text extracted |
| R5 | Highway Bridges: FHWA Could Better Assist States with Information on Corrosion Practices (GAO-21-104249) | GAO | 2021 | https://www.gao.gov/products/gao-21-104249 | Fetched |
| R6 | Prioritizing Preservation for Locally Owned Bridges (FHWA-HIF-22-046) | FHWA / TSP·2 | 2022 | https://www.fhwa.dot.gov/bridge/preservation/docs/hif22046.pdf | PDF text extracted |
| R7 | Peer Exchange Report on Corrosion Prevention and Mitigation for Highway Bridges (FHWA-HIF-23-064) | FHWA | 2023 | https://www.fhwa.dot.gov/bridge/preservation/docs/hif23064.pdf | PDF text extracted |
| R8 | Bridge Preservation Resources for Local Agencies (preventive maintenance frequency table) | Iowa DOT | n.d. (cites 2019 video) | https://iowadot.gov/media/11536/download | PDF text extracted |
| R9 | Bridge Preservation Webinar Q&A (VDOT preferred cycles) | FHWA | 2012 | https://www.fhwa.dot.gov/hfl/resources/webinar/bridge_preservation_qa.cfm | Fetched |
| R10 | Bridge Preservation (Michigan County Engineers Workshop) | Michigan Tech CTT | 2024 | https://ctt.mtu.edu/sites/ctt/files/resources/cew/2024/18-Bridge_Preservation_2024_Michigan_CEW.pdf | Search index only |
| R11 | Perspective: Guides to Preservation of Highway Bridges (AASHTO T-9 / NCHRP 14-36) | ASPIRE magazine | 2021 | https://www.aspirebridge.com/magazine/2021Spring/Perspective-GuidesToPreservationOfHighwayBridges.pdf | Search index only |
| R12 | Steel Bridge Durability and Preservation | NSBA / AISC | current | https://www.aisc.org/nsba/design-and-estimation-resources/corrosion-protection-and-durability-resources/steel-bridge-durability-and-preservation/ | Search index only (403) |
| R13 | Corrosion of bridge components under expansion joints (blog) | KTA-Tator | n.d. | https://kta.com/?p=83713 | Search index only |
| R14 | Fixing America's Bridges on a Shoestring Budget (J. Butt, Ulteig) | Roads & Bridges | 2021 | https://roadsbridges.com/fixing-americas-bridges-shoestring-budget | Fetched |
| R15 | Bridge Maintenance Best Practices Study (Kercher Group/GPI for SC OIG) | SC Office of Inspector General | 2020 | https://oig.sc.gov/sites/oig/files/Documents/Reports/2020/SCDOT%20Bridge%20Maintenance%20Best%20Practice%20Study_Final_01.pdf | PDF text extracted |
| R16 | Repair Item and CF guidance (BrM work candidates) | Montana DOT | n.d. | https://ftp.mdt.mt.gov/other/webdata/external/Bridge/BRIDGE-INSPECTION/Guidance/Repair-Item-and-CF-guidance.pdf | Search index only |
| R16b | AASHTOWare Bridge Task Force Update (E. Christie) | AASHTOWare | 2019 | https://www.aashtowarebridge.com/wp-content/uploads/2020/09/2019-02-AASHTOWare-Bridge-TF-Update-Eric-Christie.pdf | Search index only |
| R17 | Data-Supported Quantification of Bridge Deck Degradation Using GDOT's Road Maintenance Data (FHWA-GA-26-2402) | Georgia DOT / UGA | 2026 | https://rosap.ntl.bts.gov/view/dot/94410 | Abstract fetched |
| R18 | Massachusetts Infrastructure Report Card, Bridges | ASCE / BSCES | 2026 | https://infrastructurereportcard.org/state-item/massachusetts | Fetched |
| R18b | 2025 Report Card for America's Infrastructure (bridges C) | ASCE | 2025 | https://www.asce.org/publications-and-news/civil-engineering-source/society-news/article/2025/03/25/asce-report-card-gives-us-infrastructure-highest-ever-c-grade | Search index only |
| R19 | National Bridge Inventory: Massachusetts profile | ARTBA | 2025 | https://artbabridgereport.org/state/profile/MA | Fetched |
| R20 | 2024 MassDOT Highway Division Asset Management Performance Update | MassDOT | 2024 | https://www.mass.gov/doc/2024-massdot-highway-division-asset-management-performance-update/download | Search index only (403) |
| R21 | Bridge Program Update presented to the MassDOT Board | MassDOT | 2024 | https://www.mass.gov/doc/bridge-program-update-presented-to-the-massdot-board-on-february-28-2024/download | Search index only |
| R21b | VUEworks User Guide | MassDOT | n.d. | https://www.mass.gov/doc/vueworks-user-guide/download | Search index only |
| R22 | Accelerated Bridge Program (ABP) update | MassDOT | 2016 | https://www.mass.gov/info-details/accelerated-bridge-program-abp-update | Search index only (403) |
| R23 | State Program Fixes Bridges But More Need Repair (AP) | CBS Boston | 2013 | https://www.cbsnews.com/boston/news/state-program-fixes-bridges-but-more-need-repair/ | Fetched |
| R24 | Better Bridge Joint Technology (Civjan & Quinn, UMass Amherst) | MassDOT Research | 2016 | https://rosap.ntl.bts.gov/view/dot/36351 | Abstract fetched |
| R25 | NEBPP 2025 Annual Meeting Agenda (Worcester, MA) | TSP·2 / NCPP | 2025 | https://www.pavementpreservation.org/wp-content/uploads/meetings/2025_NEBPP_Agenda.pdf | PDF text extracted |
| R26 | Controls Guidelines Attachment A: Important Work Restrictions (Rev 3) | MassDOT | 2024 | https://www.mass.gov/doc/controls-guidelines-attachment-a-important-work-restrictions/download | Search index only |
| R27 | ROADS in Japan: Maintenance | MLIT Japan | current | https://www.mlit.go.jp/road/road_e/s3_maintenance.html | Fetched |
| R28 | DMRB CS 450 Inspection of highway structures (summary) | Bridge Owners Forum / National Highways | 2020 | https://www.bridgeforum.org/guidance/dmrb-cs-450-inspection-of-highway-structures/ | Search index only |
| R29 | Prioritisation of bridge rehabilitation works (TC 4.4) | PIARC | 2012 | https://www.piarc.org/en/order-library/18342-en-Prioritisation%20of%20bridge%20rehabilitation%20works | Search index only (paywalled) |
| R30 | ICRI 310.1R-2008 Guideline for Surface Preparation for the Repair of Deteriorated Concrete Resulting from Reinforcing Steel Corrosion | ICRI | 2008 | https://icri.ce21.com/item/3101r2008-english-pdf-guideline-surface-preparation-repair-deteriorated-concrete-resulting-reinforcing-steel-corrosion-342512 | Product page in search index; content not read |
| R31 | Standing Technical Committee AKH14 | TRB / National Academies | current | https://www.nationalacademies.org/committees/AKH14 | Search index only |
| R32 | TxDOT Maintenance Operations Manual: Bridge Joints | TxDOT | current | https://www.txdot.gov/manuals/mnt/ope/bridges/bridge_maintenance_actions/bridge_joints.html | Search index only |

**Not verified / gaps:** Reddit threads (not accessible); Eng-Tips thread contents (403); CIRIA bridge maintenance guidance (not found); NSBA Handbook Vol. 19 text; the exact interval tables inside the FHWA 2018 Bridge Preservation Guide (intervals above come from Iowa DOT, VDOT via FHWA, and the peer-exchange states).
