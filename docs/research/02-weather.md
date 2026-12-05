# 02 – Weather in the bridge-desk simulation

Research note for BridgeWatch MA (planning only, nothing built yet). Question: how should weather be modelled in a 13-week bridge maintenance simulation, both as a hazard that creates work and as a constraint on when crews can work, and which Massachusetts data supports it? Researched 2026-12-05.

Everything the simulation produces is **Simulated** and has to carry that label in the UI. The inputs (NOAA, USGS, NBI) are public observations, not simulated.

## Summary

1. **Use an analog-year bootstrap, not a parametric generator.** For each run, draw one historical year (1996–2025) and replay its daily GHCN-Daily weather for the target 13 weeks, using the same year for both regions. This keeps day-to-day persistence, the rain/temperature correlation and the Boston/Berkshires correlation without fitting anything. A first-order Markov chain (Gabriel & Neumann 1962; WGEN, Richardson 1981) is the fallback if we need more than 30 distinct futures.
2. **Two weather regions, two anchor stations.** Greater Boston (District 6) uses Boston Logan `USW00014739` and Western MA (District 1) uses Pittsfield Muni AP `USW00014763`. Both IDs were checked against `ghcnd-stations.txt`. The two climates differ a lot in Q1: Pittsfield averages 59 days with Tmax < 40 °F against 41 at Boston (computed below).
3. **Model weather as a calendar plus a daily gate.** The hard seasonal windows come from MassDOT practice: no concrete placement or waterproofing from Dec 1 to Mar 15 unless winter-work provisions apply. Our crew calendar is stricter (Dec 1 – Mar 31, and it is Simulated). Daily gates use ACI 306R-16's 40 °F cold-weather threshold for concrete, the dew-point and air-temperature rules for painting, and rain and snow cut-offs for all outdoor deck work.
4. **Weather creates work in two ways.** (a) *Flood → damage inspection.* After a flood or heavy-rain day in a bridge's zone, bridges over water with NBI Item 113 scour code 0–3 (scour critical), 6 (not evaluated) or U (unknown foundation) get a simulated damage inspection. This follows the NBIS definition of a damage inspection and the scour Plan of Action requirement in 23 CFR 650.313(o). (b) *Freeze–thaw → deck/joint patching.* The count of freeze–thaw days raises the chance of new patch work on decks already rated ≤ 5. The literature supports the direction of this effect but gives no MA-calibrated rate.
5. **On the map, show weather as zone shading plus storm pins.** Shade the two districts (or the NWS forecast zones in the Storm Events file) by the day's weather state, always with a text label. Pin the historical Storm Events that have lat/lon (3,615 of 6,992 rows). Give bridges with a triggered inspection the single "needs attention" accent. Live sources (NWS API, NWPS/USGS gauges) can come later. Note that USGS WaterServices shuts down on **Feb 22, 2027**, so build against `api.waterdata.usgs.gov`.

## Methods

### 1. Daily weather state per region

**Inputs:** GHCN-Daily `PRCP`, `SNOW`, `TMAX`, `TMIN` for the two anchor stations, 1996–2025, from the NCEI Access Data Service (no token):

```
https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries
  &stations=USW00014739,USW00014763&dataTypes=PRCP,SNOW,TMAX,TMIN
  &startDate=1996-01-01&endDate=2025-12-31&format=csv&units=standard
```

Fetch this once at build time, save it as a static file, and do not call it at runtime. `data/` is read-only, so the cache goes somewhere else, e.g. `web/data-cache/`.

**Option A: analog-year bootstrap (recommended).**
For run *k*, draw year *y_k* uniformly from the years where both stations have at least 90 % complete data for the target window. Then for each day *d* of the 91-day quarter and each region *r*: `W[r,d] = obs[station_r, y_k, doy(d)]`. Fill gaps by carrying the previous day forward, or with that day's value at the other station. Thirty analog years give 30 equally likely futures. Report the P10/P50/P90 of the outputs (workable days, triggered inspections, backlog). Wilks & Wilby (1999) note that parametric generators tend to under-represent interannual variance ("overdispersion"). Replaying whole real years sidesteps that.

**Option B: chain-dependent Markov generator (fallback).**
Occurrence follows a two-state first-order Markov chain (Gabriel & Neumann 1962), with a separate chain per region and per month:

- `p01 = P(wet_t | dry_{t-1})`, `p11 = P(wet_t | wet_{t-1})`; wet means PRCP ≥ 0.01 in.
- Amount on wet days: resample empirically from that month's wet-day amounts, or fit a gamma/mixed-exponential distribution (WGEN and LARS-WG both use parametric forms).
- Temperature: draw Tmax and Tmin from month-specific normal distributions conditioned on wet/dry, with lag-1 autocorrelation, as in Richardson (1981). Simpler version: resample (Tmax, Tmin) pairs from the same month and wet/dry state.
- To correlate the two regions, drive both chains with correlated uniforms. Wilks (1998), cited by Wilks & Wilby, has the method; we have not verified it here, so treat it as a pointer.

**Calibration numbers computed from GHCN-Daily, 1996–2025** (Pittsfield record starts in 1999). These came from the NCEI service this session; recompute in the build script.

| Quarter | Station | P(wet) | p01 | p11 | Days ≥ 1.0 in | Tmax < 40 °F days | Freeze–thaw days* | Share of days with Tmin < 40 °F or PRCP ≥ 0.1 in |
|---|---|---|---|---|---|---|---|---|
| Q1 Jan–Mar | Boston | 0.37 | 0.33 | 0.44 | 2.3 | 40.6 | 40.9 | 0.95 |
| Q1 Jan–Mar | Pittsfield | 0.41 | 0.34 | 0.50 | 1.2 | 58.7 | 42.7 | 0.99 |
| Q2 Apr–Jun | Boston | 0.38 | 0.31 | 0.50 | 2.3 | 0.7 | 1.5 | 0.33 |
| Q2 Apr–Jun | Pittsfield | 0.46 | 0.37 | 0.57 | 2.2 | 2.3 | 12.1 | 0.54 |
| Q3 Jul–Sep | Boston | 0.31 | 0.27 | 0.39 | 2.7 | 0 | 0 | 0.19 |
| Q3 Jul–Sep | Pittsfield | 0.45 | 0.37 | 0.54 | 3.8 | 0 | 0.2 | 0.27 |
| Q4 Oct–Dec | Boston | 0.35 | 0.29 | 0.45 | 3.0 | 13.6 | 18.6 | 0.64 |
| Q4 Oct–Dec | Pittsfield | 0.42 | 0.34 | 0.53 | 2.7 | 28.6 | 36.9 | 0.88 |

\*Freeze–thaw day: Tmax > 32 °F and Tmin < 32 °F. This is a common working definition that we chose; it is not taken from any one cited source. Pittsfield is an ASOS site and reports no `SNOW`, so for Western MA snow use a nearby cooperative station from `ghcnd-stations.txt`, or infer snow from PRCP when Tmax ≤ 34 °F (an assumption).

The useful finding: in Q1, almost every day fails a "warm and dry" test in both regions. The winter quarter therefore depends on which work types are weather-insensitive (inspection, drains, signs, bearing cleaning), not on finding weather windows for concrete.

**Storm-event climatology from `data/bridges/PUBLIC_storm_events.csv`.** The file covers Jan 2015 – Aug 2026. Distinct `EPISODE_ID`s per year, roughly, over 2015–2025:

| Region (CZ_NAME match) | Q1 | Q2 | Q3 | Q4 |
|---|---|---|---|---|
| Boston (Suffolk/Middlesex/Norfolk/Essex): Flood + Flash Flood | 0.3 | 1.8 | 5.5 | 0.9 |
| Boston: Heavy Snow + Winter Storm + Blizzard | 4.3 | 0.3 | 0 | 0.8 |
| West (Berkshire/Hampden/Hampshire/Franklin): Flood + Flash Flood | 0.5 | 1.1 | 4.5 | 0.6 |
| West: Heavy Snow + Winter Storm + Blizzard + Ice | 5.6 | 0.1 | 0 | 2.2 |

These rates are reported events, which carry reporting bias (see Risks). Use them to calibrate and to draw pins on the map. The daily driver should be GHCN precipitation, because Storm Events only covers 2015 onward and only at forecast-zone resolution.

### 2. Hazard rules (weather creates work)

**Flood → damage inspection (Simulated work order).**
- NBIS (23 CFR 650.305) defines a damage inspection as "an unscheduled inspection to assess structural damage resulting from environmental factors or human actions". § 650.311(d) leaves the criteria and intervals for damage and special inspections to each agency's written procedures. § 650.313(o) requires a scour POA for scour-critical and unknown-foundation bridges, and requires that the POA be carried out.
- Our trigger, a heuristic to show the engineer:
  `flood_day[r,d] = PRCP_24h ≥ T24 OR PRCP_72h ≥ T72 OR (analog year ≥ 2015 AND a Flood/Flash Flood episode in Storm Events for a zone in r on d)`.
  T24 and T72 should come from NOAA Atlas 14 Vol. 10 at each anchor station, e.g. the 1-year or 2-year ARI depth for 24 h and 3 days. Look these up on PFDS. **We have not looked up the depths, so do not hard-code numbers from this note.**
- Eligible bridges: those over water (NBI Item 42B service-under code shows waterway) with Item 113 in {0, 1, 2, 3} (scour critical), 6 (scour calculation not yet done) or U (unknown foundation). Item 113 codes are defined in the FHWA NBI Coding Guide; a 1995 copy is at `data/bridges/rules/PUBLIC_massdot_inspection_handbook/fhwa_nbi_coding_guide_1995.pdf`.
- Timing: the work order is created on day *d* and due within 1–3 days (a parameter). HEC-18 and FHWA scour guidance stress observing during and right after high water, because live-bed scour holes can refill as the flood recedes. Priority goes to codes 0–2, then 3, then U and 6.
- Crew: it consumes inspection-team hours, not maintenance crew hours. If the inspection finds a problem, it may create a "scour countermeasure" job, which only the `*-CONTRACTOR` rows of the crew calendar can do (`CAN_DO` field).

**Freeze–thaw → deck/joint patch demand (Simulated).**
- Mechanism: chlorides from de-icing salt plus freeze–thaw cycles drive deck delamination and spalling. Washer et al. (2022, Missouri, NBI Cox regression) found de-icing salt had the largest effect on cast-in-place deck deterioration. A 2025 Gaussian-process study (MPC-25-579) found the number of freeze–thaw cycles was the strongest predictor of deck delamination. On asphalt wearing surfaces, potholes form through the same water-freeze-traffic mechanism (Abed et al. 2023). Hershfield (1979) warns that cycle counts alone did not explain the bad 1977–78 pothole winter in the Northeast, so treat the effect as noisy.
- Rule: each week, for bridges with deck condition (Item 58) ≤ 5, `P(new patch WO in week w) = 1 − exp(−λ0 · (1 + β · FT_w))`, where FT_w is the number of freeze–thaw days in the bridge's region that week. Thawing after a run of freeze days gets extra weight: count a day double if it is the first thaw after ≥ 3 frozen days. λ0 and β are **unvalidated parameters**. Calibrate them against the seasonality of `SIMULATED_work_orders.csv`, show them as sliders, and never present them as engineering fact.
- Snow and ice days do not create bridge work directly, but they take district maintenance crews away. See the productivity rules below.

### 3. Constraint rules (weather blocks or slows work)

Following Moselhi, Gong & El-Rayes (1997) and El-Rayes & Moselhi (2001), each simulated day gets two effects. A **stop** effect makes the day non-working for a work type. A **productivity factor** f ∈ (0, 1] multiplies crew hours on working days. Effective weekly capacity:

```
cap[crew, w] = HOURS_PER_WEEK_AVAILABLE[crew] × (1/5) × Σ_{d∈w, weekday} open[type,d] × f[d]
```

A job of type *t* with `EST_HOURS = h` is scheduled only on days where `open[t,d] = 1` and the seasonal window allows *t*. Ballesteros-Pérez et al. (2018) fit sine curves to the share of workable days across the year. For us, the empirical day-of-year share from the 30 analog years serves the same purpose and also drives the "expected workable days" tile.

## Data sources

| Source | What it gives us | URL | Access |
|---|---|---|---|
| NOAA Storm Events (already in repo) | Event type, zone, begin/end time, often lat/lon, narratives; 2015–2026 MA subset | https://www.ncei.noaa.gov/stormevents/ ; bulk files at https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/ | Repo copy at `data/bridges/PUBLIC_storm_events.csv`. Bulk files are named `StormEvents_details-ftp_v1.0_dYYYY_cYYYYMMDD.csv.gz`; d2026 was updated 2026-11-19 |
| GHCN-Daily | Daily PRCP/SNOW/TMAX/TMIN per station; the main simulation driver | https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily ; station list https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-stations.txt | NCEI Access Data Service `https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries…`, no token. Pre-fetch at build time |
| NOAA U.S. Climate Normals 1991–2020 (daily) | Daily normal Tmax/Tmin/precip, freeze-date probabilities; sanity check and "typical day" tooltip | https://www.ncei.noaa.gov/products/land-based-station/us-climate-normals ; files https://www.ncei.noaa.gov/data/normals-daily/1991-2020/ | CSV per station, also on AWS `noaa-normals-pds` |
| NOAA Atlas 14 Vol. 10 (Northeastern States, v3 2019) | Precipitation depth by duration and return period; sets the flood trigger thresholds T24/T72 | https://hdsc.nws.noaa.gov/pfds/ ; report https://www.weather.gov/media/owp/oh/hdsc/docs/Atlas14_Volume10.pdf | PFDS point-and-click with CSV export; GIS grids also available. Look up once and store the values with their source |
| NWS API (api.weather.gov) | 7-day gridpoint forecast and active alerts for MA (for a future "next 7 days" mode) | https://www.weather.gov/documentation/services-web-api | `GET /points/{lat},{lon}` → `forecast` URL; `GET /alerts/active?area=MA`. No key, but a `User-Agent` header is required (use a generic app name, not personal details). Rate limits not published |
| NOAA National Water Prediction Service (NWPS) | River gauge observed/forecast stage and flood categories (action/minor/moderate/major); replaced AHPS on 2024-03-27 | https://water.noaa.gov/ ; API docs https://api.water.noaa.gov/nwps/v1/docs/ | `GET /nwps/v1/gauges/{LID}` and `/stageflow`. No history beyond crests |
| USGS Water Data APIs (OGC) | Streamgage locations, continuous and daily discharge/stage; links bridges over water to the nearest gauge | https://api.waterdata.usgs.gov/ (e.g. `/ogcapi/v1/collections/continuous`, `/daily`, `/monitoring-locations`) | API key signup offered. **Legacy waterservices.usgs.gov is slowed from Jan 2027 and shut down 2027-02-22**, so do not build on it |
| FHWA NBI / MassDOT NBI (in repo) | Item 113 scour code, Item 42B, Item 58 deck rating, lat/lon | `data/bridges/stretch/PUBLIC_nbi_massachusetts_full_2025.txt`, `DERIVED_bridges.csv` | Local, read-only via `node:sqlite` |
| MassDOT Bridge Inspection Handbook (2015, revised; 2025 edition noted) | Inspection types, damage inspection report form, MassDOT coding | https://www.mass.gov/info-details/2015-bridge-inspection-handbook | Chapters 4 and 9 are in the repo. Chapter 3 (frequency/scheduling) returned 403 to our fetcher, so read it in a browser |
| MassDOT Construction Contract Time Determination guidelines, Attachment A "Important Work Restrictions" | Winter shutdown windows: concrete and waterproofing Dec 1 – Mar 15; HMA base paving Nov 15 – Apr 1 | https://www.mass.gov/doc/controls-guidelines-attachment-a-important-work-restrictions-0/download | PDF; 403 to our fetcher, content confirmed through search snippets only (see Risks) |
| MassDOT Standard Specifications for Highways and Bridges (2025) | Governing text for cold-weather concrete (Subsection 8.03 winter work, Section 901.72) | https://www.mass.gov/doc/2025-standard-specifications-for-highways-and-bridges-division-ii-construction-details/download | PDF. Exact temperature limits **not verified** here |

## Weather → work rules

Abbreviations: P = daily precip (in), Tn/Tx = daily min/max air temperature (°F), S = snowfall (in). Threshold values marked "param" are our assumptions and should be exposed as settings. Every output is Simulated.

| Weather condition (region, day) | Work types affected | Effect | Basis |
|---|---|---|---|
| Date in Dec 1 – Mar 15 (MassDOT), or Dec 1 – Mar 31 (repo crew calendar, Simulated) | Deck concrete, joint work, waterproofing membrane/sealant | Blocked for in-house crews; contractor only "with cold-weather protection" | MassDOT CTD Attachment A; `SIMULATED_crews_calendar.csv` `WINTER_RESTRICTION` |
| Tn < 40 °F, or forecast to drop below 40 °F within the protection period | Cast-in-place concrete, concrete deck patching | Blocked unless heated enclosure; contractor-only with productivity factor 0.6 (param) | ACI 306R-16 cold-weather definition (40 °F) |
| Tx < 40 °F, or steel surface ≤ 5 °F above dew point, or rain or mist | Painting, coating touch-up, blasting | Blocked | Kansas DOT and Ohio DOT specs (40 °F air, 5 °F dew-point margin); MassDOT exact limits not verified |
| Tx < 40 °F (param; manufacturer-dependent) or P ≥ 0.01 that day | Joint sealing, crack sealing | Blocked | Sealant manufacturers and state specs typically require dry, above-freezing substrate. **No primary source verified; treat as param** |
| P ≥ 0.10 | All outdoor deck work (patching, joints, drains, railing) | Day lost for that type | Rule pattern from Moselhi et al. 1997 / El-Rayes & Moselhi 2001. Threshold is a param |
| 0.01 ≤ P < 0.10 | Same as above | Productivity factor f = 0.8 (param) | Same |
| S ≥ 1 (or P ≥ 0.1 with Tx ≤ 34) | All in-house crews | Crews go to snow and ice duty: capacity 0 that day and 0.5 the next (param) | Assumption: district maintenance staff do winter operations. Confirm with MassDOT |
| Tx < 32 (working day) | Weather-insensitive tasks (inspection, bearing cleaning, signs, drains) | f = 0.75 (param) | Cold reduces productivity (Moselhi et al. 1997) |
| `flood_day` (P24 ≥ T24 or P72 ≥ T72 or Storm Events flood episode) | Bridges over water with Item 113 ∈ {0,1,2,3,6,U} | **Creates** a damage inspection (Simulated) due in 1–3 days. Underwater, scour-countermeasure and in-channel work blocked until 2 days after the last flood day (param) | 23 CFR 650.305/650.311(d)/650.313(o); HEC-18 (2012); HEC-23 (2009) POA |
| Flood-gauge stage ≥ NWPS "action" or "minor" category at the nearest gauge (live mode only) | Same bridges | Same trigger, plus a "monitor" badge for scour-critical bridges with a monitoring-type POA | FHWA 2012 risk-based scour memo (POA includes closure triggers); NWPS flood categories |
| Freeze–thaw days FT_w in week w | Decks with Item 58 ≤ 5 | **Creates** patch work orders with P = 1 − exp(−λ0(1 + β·FT_w)) | Washer et al. 2022; MPC-25-579 (2025); Abed et al. 2023 (direction only; parameters unvalidated) |
| Coastal Flood episode (Storm Events, Boston zones) | Coastal/tidal bridges (Item 113 = T) | Creates a damage inspection (Simulated) | Same NBIS basis; Storm Events coastal-flood type |
| Heat (Tx ≥ 90 °F) | Concrete placement | f = 0.8, earlier shift start (param) | ACI hot-weather guidance (ACI 305) exists but was **not reviewed here** |

### Map presentation

- **Zone layer:** shade District 6 and District 1 (or the Storm Events NWS zones, using `CZ_NAME` + `CZ_FIPS`) by the simulated day's state. Use the neutral scale "Workable / Limited / Stopped" with the label text always visible, plus a small lucide icon (`CloudRain`, `Snowflake`, `ThermometerSnowflake`, `Waves`). No colour-only encoding.
- **Storm pins:** historical Storm Events with `BEGIN_LAT/BEGIN_LON` that fall in the analog year's quarter. When the analog year is ≥ 2015, label each pin "Observed event, <date>". Its effect on bridges is still Simulated.
- **Bridges:** a triggered damage inspection, or a job blocked past its due date, gets the single "needs attention" accent ring. A tooltip names the rule that fired, e.g. "P72 = 3.4 in ≥ threshold; Item 113 = 3 (scour critical)".
- **Timeline scrubber:** 13 weeks × 7 days, with a strip chart of workable days per region per week (shadcn `chart`). The P10–P90 band across analog years is the honest uncertainty display.

## Risks and unknowns

- **MassDOT-specific post-flood rules are unverified.** The handbook chapter on frequency and scheduling (Ch. 3) and the CTD Attachment A both returned HTTP 403 to our fetcher. The Attachment A dates (Dec 1 – Mar 15) come from search-result excerpts of the 2024-era document, and a "Calendar 10" variant with a Dec 15 start also exists. Before the demo, someone should read Ch. 3 and Ch. 4 (Ch. 4 and Ch. 9 are already in `data/bridges/rules/`) and the 2025 Standard Specs Div. II. The NBIS itself sets **no** federal post-flood interval; it leaves that to the agency.
- **Flood thresholds are placeholders** until we look up the Atlas 14 values. Point rainfall at one airport is a weak proxy for streamflow at a specific bridge, especially in the Berkshires, where a whole valley can flood from rain the station never recorded.
- **Two stations stand in for two regions.** Coastal Boston is milder than inland Middlesex or Norfolk. Pittsfield (351 m) represents the hill towns better than the Connecticut River valley around Springfield. A third station would fix this: Westfield Barnes `USW00014775` or Chicopee/Westover `USW00014703`.
- **Storm Events reporting bias.** Episodes per year swing a lot (e.g. 168 flood rows in 2018, 22 in 2024). Counts depend on who reported and how forecast offices zone the state. Use the file for pins and calibration, not as ground truth.
- **Non-stationarity.** 1996–2025 analogs under-represent recent extreme rainfall trends. Atlas 14 Vol. 10 does not account for future climate; we did not check whether NOAA Atlas 15 has been released.
- **Deterioration parameters (λ0, β) have no MA calibration.** The literature disagrees on the size of the freeze–thaw effect when salt is held constant (Texas and Missouri vs Idaho findings). These must be shown as adjustable assumptions.
- **Joint-sealant and painting limits vary by product and spec.** The thresholds in the rules table come from other states. MassDOT values are not verified.
- **API churn.** USGS WaterServices shuts down 2027-02-22. The NWS API plans to replace the User-Agent header with API keys. NWPS has no historical stage. Keep all live sources optional and out of the core simulation.
- **"No LLM in the app" is fine here.** Every rule above is deterministic, apart from a seeded random draw of the analog year. Seed it so a run can be reproduced and a sign-off can reference it.

## References

All references below were confirmed to exist via search or fetch during this session, unless marked.

1. Arneson, L.A., Zevenbergen, L.W., Lagasse, P.F., Clopper, P.E. (2012). *Evaluating Scour at Bridges, 5th ed.* (HEC-18), FHWA-HIF-12-003. FHWA. https://www.fhwa.dot.gov/engineering/hydraulics/pubs/hec/hec18.pdf ; ROSA P https://rosap.ntl.bts.gov/view/dot/42053
2. Lagasse, P.F., et al. (2009). *Bridge Scour and Stream Instability Countermeasures: Experience, Selection, and Design Guidance, 3rd ed.* (HEC-23), Vol. 1 FHWA-NHI-09-111, Vol. 2 FHWA-NHI-09-112. FHWA. https://www.fhwa.dot.gov/engineering/hydraulics/pubs/09111/ ; https://rosap.ntl.bts.gov/view/dot/856 (author list beyond the lead author not verified here)
3. FHWA (1991). Technical Advisory T 5140.23, *Evaluating Scour at Bridges*, Oct 28, 1991. Archived: https://webarchive.library.unt.edu/web/20090509104124/http://www.fhwa.dot.gov/legsregs/directives/techadvs/t514023.htm (current status not verified)
4. Lwin, M.M. / FHWA Office of Bridge Technology (2012). *Guidance on Applying Risk Based, Data Driven Decision-Making Process to the FHWA Scour Program*, memo, April 9, 2012. https://www.fhwa.dot.gov/engineering/hydraulics/scourtech/120409.cfm
5. 23 CFR Part 650 Subpart C, National Bridge Inspection Standards (final rule 87 FR 27429, May 6, 2022), §§ 650.305, 650.311(d), 650.313(o). https://www.ecfr.gov/current/title-23/chapter-I/subchapter-G/part-650/subpart-C ; https://www.federalregister.gov/documents/2022/05/06/2022-09512/national-bridge-inspection-standards
6. MassDOT (2015, rev.). *Bridge Inspection Handbook*. https://www.mass.gov/info-details/2015-bridge-inspection-handbook (Ch. 4 and Ch. 9 are in the repo; Ch. 3 not read)
7. MassDOT. *Construction Contract Time Determination Guidelines – Attachment A: Important Work Restrictions.* https://www.mass.gov/doc/controls-guidelines-attachment-a-important-work-restrictions-0/download (content seen only via search excerpts)
8. ACI Committee 306 (2016). *ACI 306R-16 Guide to Cold Weather Concreting.* American Concrete Institute. Preview: https://www.concrete.org/Portals/0/Files/PDF/Previews/306R-16_preview.pdf (40 °F definition also quoted in NIH ORF Technical Bulletin, April 2021: https://orf.od.nih.gov/TechnicalResources/Documents/Technical%20Bulletins/21TB/Cold%20Weather%20Concreting%20-%20April%202021%20Technical%20Bulletin_508%20.pdf)
9. Gabriel, K.R., Neumann, J. (1962). A Markov chain model for daily rainfall occurrence at Tel Aviv. *Quarterly Journal of the Royal Meteorological Society* 88(375): 90–95. doi:10.1002/qj.49708837511
10. Richardson, C.W. (1981). Stochastic simulation of daily precipitation, temperature, and solar radiation. *Water Resources Research* 17(1): 182–190. doi:10.1029/WR017i001p00182 (pages verified via secondary sources; issue number and DOI not directly verified)
11. Richardson, C.W., Wright, D.A. (1984). *WGEN: A Model for Generating Daily Weather Variables.* USDA-ARS, ARS-8 (seen as a citation only).
12. Semenov, M.A., Barrow, E.M. (1997). Use of a stochastic weather generator in the development of climate change scenarios. *Climatic Change* 35: 397–414. https://research-portal.uea.ac.uk/en/publications/use-of-a-stochastic-weather-generator-in-the-development-of-clima/
13. Semenov, M.A., Brooks, R.J., Barrow, E.M., Richardson, C.W. (1998). Comparison of the WGEN and LARS-WG stochastic weather generators for diverse climates. *Climate Research* 10: 95–107. https://int-res.com/articles/cr1998/10/c010p095.pdf
14. Wilks, D.S., Wilby, R.L. (1999). The weather generation game: a review of stochastic weather models. *Progress in Physical Geography* 23(3): 329–357. https://perso.univ-rennes1.fr/valerie.monbet/doc/Wilks&Wilby.pdf
15. Moselhi, O., Gong, D., El-Rayes, K. (1997). Estimating weather impact on the duration of construction activities. *Canadian Journal of Civil Engineering* 24(3): 359–366. doi:10.1139/l96-122
16. El-Rayes, K., Moselhi, O. (2001). Impact of rainfall on the productivity of highway construction. *Journal of Construction Engineering and Management* 127(2): 125–131. doi:10.1061/(ASCE)0733-9364(2001)127:2(125)
17. Ballesteros-Pérez, P., Smith, S.T., Lloyd-Papworth, J.G., Cooke, P. (2018). Incorporating the effect of weather in construction scheduling and management with sine wave curves: application in the United Kingdom. *Construction Management and Economics* 36(12): 666–682. doi:10.1080/01446193.2018.1478109 (open access: https://centaur.reading.ac.uk/74639/)
18. Washer, G., Myers, J., Hammed, M., Brown, H. (2022). *Evaluation of Missouri's NBI Data to Predict the Deterioration of Bridges.* MoDOT cmr 22-005. https://rosap.ntl.bts.gov/view/dot/63366
19. Mountain-Plains Consortium (2025). *Addressing the Feasibility of Employing NDE Data for Bridge Condition Assessment Using Gaussian Process Regression*, MPC-25-579. https://www.ugpti.org/resources/reports/downloads/mpc25-579.pdf (authors not recorded here)
20. Abed, A., Rahman, M., Thom, N., Hargreaves, D., Li, L., Airey, G. (2023). Analysis and prediction of pothole formation rate using spatial density measurements and pavement condition indicators. *Transportation Research Record*. doi:10.1177/03611981231166684
21. Hershfield, D.M. (1979). Freeze-thaw cycles, potholes, and the winter of 1977–78. *Journal of Applied Meteorology* 18(8): 1003–1007. doi:10.1175/1520-0450(1979)018<1003:FTCPAT>2.0.CO;2 (author name and end page inferred from the DOI and listing; full text not accessed)
22. Perica, S., Pavlovic, S., St. Laurent, M., Trypaluk, C., Unruh, D., Martin, D., Wilhite, O. (2015, rev. 2019 v3). *NOAA Atlas 14 Vol. 10: Precipitation-Frequency Atlas of the United States, Northeastern States.* NOAA NWS. https://www.weather.gov/media/owp/oh/hdsc/docs/Atlas14_Volume10.pdf
23. NOAA NCEI. Storm Events Database; GHCN-Daily; U.S. Climate Normals 1991–2020; Access Data Service. https://www.ncei.noaa.gov/stormevents/ ; https://www.ncei.noaa.gov/support/access-data-service-api-user-documentation ; https://www.ncei.noaa.gov/products/land-based-station/us-climate-normals
24. NOAA NWS. API Web Service documentation. https://www.weather.gov/documentation/services-web-api ; National Water Prediction Service API https://api.water.noaa.gov/nwps/v1/docs/
25. USGS. Water Services (legacy, shutdown 2027-02-22) https://waterservices.usgs.gov/ ; Water Data APIs https://api.waterdata.usgs.gov/
26. Kansas DOT and Ohio DOT bridge-painting specifications, used as examples of the 40 °F / 5 °F dew-point rules: Ohio DOT Manual of Procedures 514 https://www.dot.state.oh.us/Divisions/ConstructionMgt/OnlineDocs/2013MOP/500/514.htm ; FHWA bridge coating inspection field manual https://www.fhwa.dot.gov/publications/research/infrastructure/structures/98084/paintinga.cfm
27. USGS (1997). Stream stability and scour assessments at bridges in Massachusetts, Open-File Report 97-558 (with Massachusetts Highway Department). https://pubs.usgs.gov/publication/ofr97558
