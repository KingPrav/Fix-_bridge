# 01 · Traffic demand, holidays and special events for bridge-work scheduling

Research note for the BridgeWatch MA simulation layer (planning only, nothing built yet). Researched 2026-12-05.
Scope: how to model traffic demand and special events so the bridge desk can see, per bridge and per day over a 13-week quarter, when crews can work, and which public Massachusetts sources can feed it.

> Labelling rule for the app: holiday and event **dates** come from real public sources. Every **derived** number in this note (hourly volume, delay, road user cost, disruption score, blocked/allowed day) is a model output and must carry the "Simulated" label in the UI.

---

## Summary

1. **Use the FHWA work zone road user cost (WZ RUC) framework as the cost core.** Delay cost = delay vehicle-hours × value of time, plus vehicle operating cost; detour delay = detour time minus normal time (Mallela & Sadasivam, FHWA-HOP-12-005, 2011). For a full bridge closure the NBI fields give a defensible first-order cost: `ADT_029 × DETOUR_KILOS_019 × (VOC per km + time cost per km)`, the same structure FHWA's Bridge Investment Program BCA tool uses for closure-detour costs.
2. **Build hourly demand from ADT with temporal factors, not from guesses.** `V(bridge, day, hour) = ADT × growth × monthly factor × day-of-week factor × hourly share`, the factor scheme in FHWA's Traffic Monitoring Guide 2022 (Ch. 3). Published shapes are enough for a hackathon: weekday traffic is bimodal (7–8 am, 4–5 pm), weekends are a single broad afternoon peak, Saturday ≈ 0.86 and Sunday ≈ 0.73 of the weekly mean, trucks drop much more on weekends and holidays (Batterman et al., 2015).
3. **Holidays are hard constraints first, cost multipliers second.** MassDOT practice is to suspend construction and lane closures over holiday weekends and the day before/after a holiday (MassDOT Engineering Directive E-04-002, standard construction notes, and every recent holiday travel advisory, e.g. no scheduled work 5 am Tue 24 Nov to 5 am Mon 30 Nov 2026 for Thanksgiving). Model them as **Blocked** days. Holiday days themselves have *lower* traffic; the problem is the getaway days around them.
4. **Classify events with the FHWA Planned Special Events typology and give each a footprint.** Five categories (discrete venue, continuous, street use, regional multi-venue, rural) map cleanly to geometry: venue point + radius (Fenway, TD Garden, Tanglewood), route polyline + buffer (Boston Marathon, parades, Head of the Charles closures on Memorial Drive), area polygon (Esplanade on July 3–4), and corridor (Mohawk Trail foliage weekends). Each event gets a time window (arrival, event, departure) and a demand multiplier.
5. **The data exists and is mostly free and keyless.** Nager.Date for federal holidays (add MA-only holidays by hand: it does not return Patriots' Day or Suffolk County days), Boston's CKAN "Special Event License Applications" (8,604 rows, updated 3 Dec 2026, queryable API), MLB StatsAPI for Red Sox home games (tested), MassDOT WZDx/CWZ work-zone feeds, and MassDOT MS2/TCDS for count-station factors. mass.gov blocks automated fetches, so MassDOT documents have to be pulled by hand.

---

## Methods worth using

### 1. Hourly demand from NBI ADT

From `derived_bridges`: `ADT_029`, `YEAR_ADT_030`, `FUTURE_ADT_114`, `YEAR_OF_FUTURE_ADT_115`, `PERCENT_ADT_TRUCK_109`, `TRAFFIC_LANES_ON_028A`, `TRAFFIC_DIRECTION_102`.

**Growth to the simulation year** (geometric interpolation between the two NBI points):

```
g      = (FUTURE_ADT_114 / ADT_029) ^ (1 / (YEAR_OF_FUTURE_ADT_115 - YEAR_ADT_030))
ADT_y  = ADT_029 × g ^ (y - YEAR_ADT_030)
```

**Daily volume** (TMG 2022 §3.1.4.7 defines monthly factors as AADT/MADT; we need the inverse to go from AADT to a given month):

```
V_day(b, d) = ADT_y(b) × M[class(b), month(d)] × W[class(b), dow(d)] × Hol(d) × Π_k E_k(b, d)
```

- `M` = MADT/AADT for the month (the inverse of the TMG monthly adjustment factor). Ideally from a MassDOT MS2 continuous count station in the same factor group; fallback is a generic curve flagged as an assumption.
- `W` = day-of-week ratio. Defaults from Batterman et al. (2015): Mon–Fri ≈ 1.05–1.15, Sat ≈ 0.86, Sun ≈ 0.73 (total vehicles); commercial ≈ 0.45 Sat, 0.20 Sun.
- `Hol(d)` = holiday factor on the day itself (Batterman et al.: about −38% on the six major federal holidays, Thanksgiving −34%, the Friday after −30%; Columbus Day and Veterans Day barely change). Getaway days before a holiday get a factor > 1 (assumption; calibrate to an MS2 station).
- `E_k` = event multiplier for event *k* (section 4 below).
- `class(b)` = a simple road class: urban commuter (Greater Boston), rural/recreational (Berkshires, Mohawk Trail). TMG §3.1.4.4 treats a road as recreational when the highest-hour vs 30th-highest-hour ratio gap is large; Western MA routes should get a summer/October-weighted `M`.

**Hourly volume**:

```
V(b, d, h) = V_day(b, d) × H[daytype(d), h]      with Σ_h H = 1
daytype ∈ {weekday, saturday, sunday/holiday}
```

`H` shapes: weekday bimodal (peaks 7–8 am and 4–5 pm, lowest 1–4 am), weekend unimodal (peak ~3–5 pm Sat, ~2–3 pm Sun) (Batterman et al., 2015). The K-factor (design hour volume / AADT, conventionally around the 30th highest hour) is a sanity check on the peak value of `H`, not an input. Directional split `D` only matters for two-way bridges (`TRAFFIC_DIRECTION_102 = 2`) where one direction is closed.

### 2. Lane closure: capacity, queue and allowed windows

For a partial (lane) closure on a bridge with `n` lanes in the direction of travel, open lanes `n - c`:

```
C_wz = (n - c) × c_lane × f_wz           (veh/h)
Q(h) = max(0, Q(h-1) + V_dir(h) - C_wz)   (deterministic queue, hourly steps)
Delay_queue(veh·h) ≈ Σ_h Q(h)            (vehicles queued × 1 h step)
Delay_speed(veh·h) = Σ_h V(h) × L_wz × (1/v_wz - 1/v_up)
```

This is the deterministic queuing approach used in FHWA-HOP-12-005 (example 2.2 compares hourly volumes against a work zone capacity to find queueing hours), by QuickZone, and in the optimisation literature (Jiang & Adeli 2003; Chien, Tang & Schonfeld 2002). `c_lane` and `f_wz` are parameters to take from the Highway Capacity Manual work zone chapter or a MassDOT value; I have not verified a specific number, so keep them as named constants labelled "Simulated assumption".

**Allowed closure window** (the "lane closure chart" approach several DOTs use): an hour is closable if `V_dir(h) ≤ α × C_wz` (α ≈ 0.9 leaves headroom). A work shift needs a contiguous block of closable hours at least the crew's shift length. MassDOT's standard notes give daytime work hours of 9:00 am to 3:30 pm on weekdays unless otherwise permitted, which is a good default window to test first; night windows are the alternative for high-ADT Boston bridges.

### 3. Road user cost (RUC)

From FHWA-HOP-12-005:

```
VOT_car  = w_p × VOT_personal × AVO_p + w_b × VOT_business × AVO_b      ($/veh·h)
VOT_truck = driver compensation × AVO_truck                                ($/veh·h)
RUC_delay = Delay(veh·h) × [ (1 - T) × VOT_car + T × VOT_truck ]           T = PERCENT_ADT_TRUCK_109/100
RUC_voc   = speed-change + stopping + idling VOC (optional for the hackathon)
```

Unit values: take the current USDOT *Benefit-Cost Analysis Guidance for Discretionary Grant Programs* appendix (value of travel time per person-hour, average vehicle occupancy, VOC per mile for light-duty and commercial vehicles). I could not open the PDF (transportation.gov returns 403 to automated fetches), so the numbers must be copied in by hand and dated.

**Full closure with detour** (bridge deck replacement, joint replacement on a single-lane structure):

```
detour_km  = DETOUR_KILOS_019          (NBI Item 19 = total ADDITIONAL travel if the bridge closes)
t_extra(h) = detour_km / v_detour      (Item 19 is already the extra length, so no "minus normal route" term)
RUC_detour/day = ADT_day × [ detour_km × VOC_km + t_extra × VOT_mix ]
```

This is the same structure as FHWA's Bridge Investment Program BCA tool (AADT × detour distance × per-mile cost × days) and the FHWA-HOP-12-005 detour formula `(detour length / detour speed) - (normal length / upstream speed)`. Per-hour version: replace `ADT_day` with `V(b, d, h)` and sum over the closure hours.

**Data checks in our 200 bridges** (read-only query on `bridges.sqlite`):

| Check | Greater Boston (140) | Western MA (60) | Handling |
|---|---|---|---|
| `DETOUR_KILOS_019 = 0` | 20 | 1 | Unknown or "no meaningful detour". Do not treat as free; use a cluster median and flag it. |
| `DETOUR_KILOS_019 = 199` | 0 | 4 | Treat as a sentinel (no practical detour; legacy Item 19 used 99 for "99 miles or more"). Full closure effectively not allowed. |
| `ADT_029 = 0` | 5 | 0 | Missing. Impute from functional class median; flag. |
| `YEAR_ADT_030` before 2015 | 16 | 0 | Old count; growth extrapolation is weak. Flag. |
| mean detour (1–198 km) | 3.1 km | 4.9 km | Short urban detours, longer rural ones, as expected. |

Note: the legacy NBI Coding Guide sunset on 31 Dec 2025 and the SNBI replaces it; our data is the legacy format, so Item 19/29 definitions above still apply.

### 4. Event and holiday disruption model (per bridge per day)

Each event *k* is a record: `{name, category, start, end, arrival_window, departure_window, geometry, radius_or_buffer_m, attendance_band, closes_roads: bool, source_url}`.

Spatial weight for bridge *b* (lat/long from `LAT_016`/`LONG_017`, which are NBI-coded and need converting to decimal degrees):

```
dist = distance(bridge, geometry_k)              (point, polyline or polygon)
w_k(b) = 1                       if dist ≤ r_core           (on the route / inside the closure)
       = exp(-(dist - r_core)/λ_k)  if r_core < dist ≤ r_max
       = 0                       otherwise
```

Demand multiplier and hard blocks:

```
E_k(b, d, h) = 1 + β_k × w_k(b) × in_window_k(d, h)
blocked(b, d) = moratorium(d)                           (MassDOT holiday rule)
             OR (closes_roads_k AND w_k(b) = 1 AND d ∈ event days)
             OR winter restriction from SIMULATED_crews_calendar (work-type specific)
```

`β_k` by FHWA PSE category and attendance band (assumption, labelled Simulated): e.g. discrete venue 0.15–0.4 within 1–2 km during arrival/departure hours; street-use events = hard block on the route plus 0.2–0.5 on parallel routes; continuous events (fairs, foliage) 0.1–0.3 all day on weekends. These are placeholders to calibrate, not literature values; the literature (Kwoczek et al. 2014; NCHRP Synthesis 309) supports the shape (impact concentrated in arrival/departure periods and near the venue) rather than universal numbers.

**Day status for the map** (what the bridge desk sees):

```
status(b, d) = Blocked     if blocked(b, d)
             = Night only  if no daytime closable window but a night window exists
             = Costly      if min-window RUC > p80 of that bridge's quarter
             = Open        otherwise
disruption_index(b, d) = min-window RUC(b, d) / median over quarter RUC(b, ·)
```

### 5. From disruption to a crew schedule

Over the 13 weeks, the scheduler (deterministic, no LLM) assigns each work order from `SIMULATED_work_orders` to a crew from `SIMULATED_crews_calendar` (respect `HOURS_PER_WEEK_AVAILABLE`, `CAN_DO`, `WINTER_RESTRICTION`, `BOOKED_THROUGH`) and to a day/window minimising `Σ RUC` subject to Blocked days. A greedy "most constrained bridge first, cheapest feasible window" pass is enough for a demo; the literature uses genetic algorithms or ant colony search for the full problem (Tang & Chien 2008; Jiang & Adeli 2003), which is overkill here. Show the counterfactual ("if scheduled on the worst feasible day instead: +$X Simulated RUC") so engineers see why a day was chosen.

---

## Massachusetts data sources

| Source | What it gives | URL | Access | Licence / terms |
|---|---|---|---|---|
| NBI fields in `data/bridges/bridges.sqlite` | ADT, year, future ADT, % trucks, detour km, lanes, direction, lat/long | local (`derived_bridges`) | Local, read-only | Project data (from enlaye/grokathon) |
| MassDOT Traffic Count Data System (MS2 TCDS) | Continuous count stations, hourly volumes, class and speed; source for monthly/DOW/hourly factors | https://mhd.ms2soft.com/tcds/tsearch.asp?loc=Mhd&mod=TCDS (linked from https://www.mass.gov/traffic-volume-and-classification) | Free web UI, CSV export per station; no documented public API | MassDOT public data; check terms on site |
| MassDOT Road Inventory (via MassGIS "MassGIS-MassDOT Roads") | Segment AADT, functional class, lanes; can cross-check `ADT_029` | https://www.mass.gov/info-details/massgis-data-massgis-massdot-roads | Free download (file GDB/shapefile) and ArcGIS feature service | MassGIS public data |
| MassDOT WZDx / Connected Work Zones (CWZ) feed | Current and planned work zones statewide (GeoJSON, WZDx-based) | https://catalog.data.gov/dataset/massachusetts-department-of-transportation-massdot-work-zone-data-exchange-wzdx-v3-1-feed- ; developer page https://www.mass.gov/info-details/highway-data-for-developers | Free, CWZ needs a free MassDOT Work Zones API portal account + key | USDOT ITS DataHub / MassDOT terms |
| MassDOT holiday travel advisories | Exact holiday moratorium dates and times each year | e.g. https://www.mass.gov/news/massdot-releases-2026-thanksgiving-holiday-travel-advisory | Manual (mass.gov blocks scripted fetches, HTTP 403) | Public press releases |
| MassDOT Engineering Directive E-04-002 (2003) and standard construction notes | Rule: no work weekends, holidays, or the day before/after a holiday without approval; weekday daytime hours 9:00–3:30 | https://www.mass.gov/doc/guidance-for-designers-to-minimize-travel-delays-during-construction-operations/download | Manual download | Public |
| Nager.Date public holiday API | US federal holidays with observed dates, plus long weekends | https://date.nager.at/api/v3/PublicHolidays/{year}/US , https://date.nager.at/api/v3/LongWeekend/{year}/US | Free, no key (tested 2026-12-05) | MIT-licensed project (github.com/nager/Nager.Date); service free for use |
| MA legal holidays (MGL c.4 §7 cl.18) | Patriots' Day (3rd Monday of April, statewide); Evacuation Day (17 Mar) and Bunker Hill Day (17 Jun) in Suffolk County only | https://www.sec.state.ma.us/divisions/cis/legal-holidays.htm | Static; encode by rule | Public law |
| Boston "Special Event License Applications" (CKAN) | 8,604 permitted public events since 2001: name, status, location text, address, start/end date. ~900–1,050 per year 2023–2026 | https://data.boston.gov/dataset/special-event-license-applications ; API `https://data.boston.gov/api/3/action/datastore_search?resource_id=fb05bfda-a57e-4d97-948b-4f1949ba3c8a` | Free CKAN datastore API, no key; complex SQL queries are blocked by Cloudflare, simple `datastore_search` works | "License not specified" in CKAN metadata; treat as City of Boston open data and attribute |
| MLB StatsAPI | Red Sox home games at Fenway with UTC start times | `https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=111&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` | Free, no key (tested; returned Fenway games for April 2026) | Undocumented MLB API; MLB copyright notice applies, fine for internal demo, not for redistribution |
| DCR / City of Cambridge advisories | Road closures for July 4 (Storrow Drive closed Charles Circle to Bowker Overpass from 3 pm on 3 July in 2026), Head of the Charles (Memorial Drive closed both ways, 7 am Sat 17 Oct to 9 pm Sun 18 Oct 2026) | https://www.cambridgema.gov/Departments/transportation/News/2026/06/fourthofjulystreetclosures ; https://www.mass.gov/advisory/dcr-traffic-and-parking-advisory-head-of-the-charles-regatta | Manual, yearly | Public notices |
| B.A.A. Boston Marathon course | Route (Hopkinton to Copley via Comm Ave / Beacon St in Boston), Patriots' Day | https://www.baa.org/races/boston-marathon/enter/course-information ; community GeoJSON https://gist.github.com/jwass/11119254 (2014, verify against current course) | Manual / GeoJSON | B.A.A. content copyrighted; gist has no stated licence, so redraw or use only as a reference |
| BSO Tanglewood season | Late June to Labor Day weekend, Lenox, main gate on Route 183 | https://www.bso.org/press/boston-symphony-orchestra-announces-2026-tanglewood-season | Manual | Public |
| Ashfield Fall Festival | Sat–Sun of Columbus Day weekend in Ashfield (13 of our Western MA bridges are in Ashfield) | https://explorewesternmass.com/event/ashfield-fall-festival/ (organiser: ashfieldfallfestival.org) | Manual | Public |
| Big E (Eastern States Exposition) | 17 days mid-Sept to early Oct, West Springfield; ~1.27 M visitors in 2026 | https://www.mass.gov/massachusetts-state-exposition-building-0 | Manual | Public. Note: West Springfield is MassDOT District 2, outside our 60 District 1 bridges; include only as a regional (Mass Pike) effect if at all |
| NOAA storm events (already local) | `PUBLIC_storm_events.csv` for weather blackout days | local | Local | Public (NOAA) |

Not found or not usable: a public Mass511 developer API for planned events (only the MassDOT incident and WZDx/CWZ feeds are documented); an official GIS layer for the Boston Marathon course; a public MassDOT District 1 or District 6 lane-closure-hours table (these live in contract special provisions).

---

## Event & holiday calendar approach

**One table, three tiers, all with a `source_url` and a `confidence` flag.**

1. **Rule-based holidays (generated, high confidence).** Pull federal holidays from Nager.Date for the quarter's year(s); add Patriots' Day (3rd Monday of April), and for Suffolk County bridges (Boston) Evacuation Day (17 Mar) and Bunker Hill Day (17 Jun), shifted to Monday if they fall on Sunday. Nager.Date's 2027 US list does not include Patriots' Day (checked), so this step is required.
2. **MassDOT moratorium (derived from tier 1, high confidence on the rule, medium on exact hours).** For each holiday: block the holiday, the day before and the day after, and the full weekend when the holiday makes a long weekend (Nager.Date `LongWeekend` endpoint returns these). Thanksgiving: block Tuesday 5 am to the following Monday 5 am, matching the 2026 advisory. Treat Memorial Day to Labor Day as "restricted daytime" for recreational Western MA routes (a MassDOT special-provision template restricts work that impedes traffic over that summer period; confirm per contract). All of this is a reproduction of MassDOT practice, so the UI should say "Blocked: MassDOT holiday restriction (modelled)".
3. **Events (fetched or curated, medium confidence).**
   - Boston: pull Boston CKAN special events with `Status` issued/closed in the quarter; geocode the street address; filter to large ones by keyword (marathon, parade, festival, race, fireworks, walk) and by multi-day duration. Add curated anchors: Boston Marathon (Patriots' Day, route polyline), July 3–4 Esplanade (polygon + Storrow closure), Head of the Charles (Memorial Drive closure polyline, mid-October weekend), St. Patrick's Day parade (South Boston, Sunday near 17 Mar), First Night (31 Dec), Red Sox home games from MLB StatsAPI (point at Fenway, arrival 2 h before first pitch, departure ~3 h after).
   - Western MA: Tanglewood weekends (Lenox / Route 183, late June to Labor Day), Ashfield Fall Festival (Columbus Day weekend), Mohawk Trail (Route 2: Charlemont, Buckland, North Adams) foliage weekends from late September to mid-October, as a corridor multiplier rather than a block.
   - Weather: reuse `PUBLIC_storm_events.csv` to mark historical storm days for the same calendar window as a "typical risk" overlay (Simulated when projected forward).

For the current quarter (Q1 2027: Jan–Mar), the relevant items are New Year's weekend, MLK Day (18 Jan), Presidents Day (15 Feb), Evacuation Day / St. Patrick's parade (Boston), plus the crew winter restriction (no deck concrete or joint work 1 Dec–31 Mar) from `SIMULATED_crews_calendar`. Events are thin in Q1; the model gets interesting in Q2 (Marathon, Memorial Day, Red Sox season) and Q3/Q4 (July 4, Tanglewood, foliage, Head of the Charles, Thanksgiving). The UI should let the user pick the quarter.

Refresh policy: generate tiers 1–2 at build time; fetch tier 3 at build time into a local JSON/SQLite file (keeps `node:sqlite` read-only on `data/`, and avoids runtime calls to third-party APIs). Never write into `data/`.

---

## Risks / unknowns

- **MassDOT rules are contract-specific.** The holiday and hours rules above come from a 2003 directive, standard notes hosted by a town, a 2025 District 6 permit, and yearly advisories. There is no single public "lane closure hours" table for District 1 or 6. Present them as modelled defaults that an engineer can override.
- **mass.gov blocks automated fetching (HTTP 403)**, including the developer page and PDFs. Anything from mass.gov has to be pulled by hand at build time. The USDOT BCA guidance PDF was also blocked, so unit costs ($/h, $/km) still need to be filled in by hand with their dollar year.
- **ADT is old or missing for some Boston bridges** (5 zeros, 16 counts before 2015). Hourly profiles built on them are weak; flag them visibly.
- **Item 19 semantics.** 0 and 199 look like "unknown" and "no detour" sentinels. Misreading 0 as "free detour" would make those bridges look cheapest to close.
- **Bridge vs. roadway.** Many NBI records are bridges *over* a road (`TRAFFIC_LANES_UND_028B`). Work on the underside affects traffic on the road below, which has no ADT in our data. Either restrict the model to traffic *on* the bridge or flag under-bridge work as "under-road traffic not modelled".
- **Event impact magnitudes (`β_k`) are not in the literature in a transferable form.** The literature supports where and when impacts concentrate, not a universal multiplier. Keep `β_k` few, documented, and labelled Simulated.
- **Getaway-day effects** (traffic up the day before a holiday) are well known but I did not find a verified published factor; Batterman et al. measured holiday *drops*. Calibrate with an MS2 continuous station if time allows.
- **Licensing.** Boston CKAN dataset metadata says "License not specified"; MLB StatsAPI is undocumented. Fine for an internal demo, attribute both, do not redistribute raw data.
- **Lat/long format.** NBI `LAT_016`/`LONG_017` are coded degrees-minutes-seconds integers; converting wrongly will misplace event buffers.
- **Not verified:** HCM work zone capacity values, USDOT BCA unit values, and the exact text of 23 CFR 630.1010 after the 2024 amendment. Do not quote numbers for these without opening the source.

---

## References

All URLs checked on 2026-12-05 unless noted. "Search-verified" means the title, authors and identifier were confirmed from the publisher or repository record, but I did not read the full text.

1. Mallela, J., & Sadasivam, S. (2011). *Work Zone Road User Costs: Concepts and Applications* (FHWA-HOP-12-005). FHWA Office of Operations. https://ops.fhwa.dot.gov/wz/resources/publications/fhwahop12005/index.htm (Section 2 read for formulas.)
2. Federal Highway Administration (2004). *Managing Travel for Planned Special Events* (FHWA-OP-04-010). https://ops.fhwa.dot.gov/publications/fhwaop04010/toc.htm (Ch. 3 event categories read: https://ops.fhwa.dot.gov/publications/fhwaop04010/chapter3_03.htm)
3. Federal Highway Administration (2022). *Traffic Monitoring Guide* (2022 edition), Ch. 3 Traffic Data Methodologies. https://www.fhwa.dot.gov/policyinformation/tmguide/tmg_2022/traffic-data-methodologies.cfm ; full report https://www.fhwa.dot.gov/policyinformation/tmguide/2022_TMG_Final_Report.pdf
4. Batterman, S., Cook, R., & Justin, T. (2015). Temporal variation of traffic on highways and the development of accurate temporal allocation factors for air pollution analyses. *Atmospheric Environment*, 107, 351–363. https://doi.org/10.1016/j.atmosenv.2015.02.047 (open access: https://pmc.ncbi.nlm.nih.gov/articles/PMC4380130/)
5. Jiang, X., & Adeli, H. (2003). Freeway work zone traffic delay and cost optimization model. *Journal of Transportation Engineering*, 129(3), 230–241. https://doi.org/10.1061/(ASCE)0733-947X(2003)129:3(230) (search-verified)
6. Chien, S., Tang, Y., & Schonfeld, P. (2002). Optimizing work zones for two-lane highway maintenance projects. *Journal of Transportation Engineering*, 128(2), 145–155. https://doi.org/10.1061/(ASCE)0733-947X(2002)128:2(145) (search-verified)
7. Tang, Y., & Chien, S. I.-J. (2008). Scheduling work zones for highway maintenance projects: Considering a discrete time-cost relation. *Transportation Research Record*, 2055, 21–30. https://doi.org/10.3141/2055-03 (repository record: https://digitalcommons.njit.edu/fac_pubs/13019)
8. Zhang, L., Morallos, D., Jeannotte, K., & Strasser, J. (2012). *Traffic Analysis Toolbox Volume XII: Work Zone Traffic Analysis – Applications and Decision Framework* (FHWA-HOP-12-009). FHWA. https://ops.fhwa.dot.gov/publications/fhwahop12009/index.htm (search-verified)
9. Federal Highway Administration. QuickZone work zone delay estimation software (released 2002; FHWA Public Roads / Focus articles). https://www.fhwa.dot.gov/publications/focus/01dec/quickzone.cfm (search-verified; current maintenance status unknown)
10. Carson, J. L., & Bylsma, R. G. (2003). *Transportation Planning and Management for Special Events* (NCHRP Synthesis 309). Transportation Research Board. https://onlinepubs.trb.org/onlinepubs/nchrp/nchrp_syn_309b.pdf (search-verified)
11. Kwoczek, S., Di Martino, S., & Nejdl, W. (2014). Predicting and visualizing traffic congestion in the presence of planned special events. *Journal of Visual Languages & Computing*, 25(6), 973–980. https://doi.org/10.1016/j.jvlc.2014.10.028 (search-verified; author order differs in one catalogue)
12. 23 CFR Part 630 Subpart J, Work Zone Safety and Mobility (amended 89 FR 87293, 1 Nov 2024). https://www.ecfr.gov/current/title-23/chapter-I/subchapter-G/part-630/subpart-J
13. Federal Highway Administration (1995). *Recording and Coding Guide for the Structure Inventory and Appraisal of the Nation's Bridges* (Items 19, 29, 109, 114). Copy: https://www.in.gov/dot/div/contracts/standards/bridge_inspection/pubs/1995%20Recording%20and%20Coding%20Guide%20for%20the%20Structural%20Inventory%20and%20Appraisal%20of%20the%20Nations%20Bridges.pdf ; NBI ASCII format https://www.fhwa.dot.gov/bridge/nbi/format.cfm ; SNBI transition Q&A https://www.fhwa.dot.gov/Bridge/snbi/qanda/01.cfm
14. Federal Highway Administration. *Bridge Investment Program Benefit-Cost Analysis Tool User Manual*. https://highways.dot.gov/media/214781 (closure-detour cost structure confirmed from search excerpt only; the page returned 403 to direct fetch)
15. U.S. Department of Transportation (2024, Nov). *Benefit-Cost Analysis Guidance for Discretionary Grant Programs, 2025 Update*. https://www.transportation.gov/sites/dot.gov/files/2024-11/Benefit%20Cost%20Analysis%20Guidance%202025%20Update%20%28Final%29.pdf (a December 2025 update is referenced elsewhere; values not extracted, PDF blocked to automated fetch)
16. MassDOT Highway Division (2003). Engineering Directive E-04-002, *Guidance for Designers to Minimize Travel Delays During Construction Operations*. https://www.mass.gov/doc/guidance-for-designers-to-minimize-travel-delays-during-construction-operations/download (search-verified excerpt)
17. MassDOT (2026). *MassDOT Releases 2026 Thanksgiving Holiday Travel Advisory*. https://www.mass.gov/news/massdot-releases-2026-thanksgiving-holiday-travel-advisory (wording confirmed via search excerpt)
18. MassDOT. *Traffic Volume and Classification in Massachusetts* (links to MS2 TCDS). https://www.mass.gov/traffic-volume-and-classification
19. MassDOT. *Highway data for developers* (incident feed, WZDx/CWZ). https://www.mass.gov/info-details/highway-data-for-developers ; WZDx dataset: https://catalog.data.gov/dataset/massachusetts-department-of-transportation-massdot-work-zone-data-exchange-wzdx-v3-1-feed-
20. City of Boston. *Special Event License Applications* (CKAN). https://data.boston.gov/dataset/special-event-license-applications (API queried directly)
21. Nager.Date public holiday API. https://date.nager.at/API ; source https://github.com/nager/Nager.Date (API queried directly)
22. Secretary of the Commonwealth of Massachusetts. *Legal Holidays*. https://www.sec.state.ma.us/divisions/cis/legal-holidays.htm
23. City of Cambridge (2026). *Fourth of July street closures*. https://www.cambridgema.gov/Departments/transportation/News/2026/06/fourthofjulystreetclosures ; DCR Head of the Charles advisory: https://www.mass.gov/advisory/dcr-traffic-and-parking-advisory-head-of-the-charles-regatta
24. Boston Athletic Association. *Boston Marathon course information*. https://www.baa.org/races/boston-marathon/enter/course-information
