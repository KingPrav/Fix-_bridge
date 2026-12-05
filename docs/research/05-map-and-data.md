# 05. Simulation layer for the bridge desk: map and data research

Status: research for planning. Nothing here has been built.
Scope: a 13-week simulated quarter on the map (traffic hotspots, holidays, event footprints, weather, crews moving between bridges, work in progress) plus a decision panel (plan proposed, crews respond, engineer approves). No LLM. Everything the simulation generates is labelled **Simulated**.

All numbers below were queried read-only from `data/bridges/bridges.sqlite` on 2026-12-05 (sqlite3 `-readonly` and Python `mode=ro`). Nothing under `data/` was changed.

---

## 1. Data audit

### 1.1 `simulated_crews_calendar` (Simulated): all 7 rows

| CREW | DISTRICT | SIZE | HRS/WK | CAN_DO | CANNOT_DO | WINTER_RESTRICTION | BOOKED_THROUGH |
|---|---|---|---|---|---|---|---|
| D6-BRG1 | District 6 (Greater Boston) | 3 | 100 | Joints, deck patching, drains, railing, bearings cleaning, signs | Structural steel repair, bearing replacement, scour countermeasures (contract required) | No deck concrete or joint work Dec 1 - Mar 31 | 2027-01-15 |
| D6-BRG2 | District 6 (Greater Boston) | 3 | 100 | same as above | same as above | same as above | 2027-01-15 |
| D6-BRG3 | District 6 (Greater Boston) | 3 | 60 | same as above | same as above | same as above | 2027-01-15 |
| D6-CONTRACTOR | District 6 (Greater Boston) | 6 | 120 | On-call contract: structural repairs, emergency shoring, scour countermeasures | (blank) | Concrete placement only with cold-weather protection | 2027-02-28 |
| D1-BRG1 | District 1 (Western MA) | 3 | 80 | Joints, deck patching, drains, railing, bearings cleaning, signs | Structural steel repair, bearing replacement, scour countermeasures (contract required) | No deck concrete or joint work Dec 1 - Mar 31 | 2026-12-20 |
| D1-BRG2 | District 1 (Western MA) | 3 | 60 | same as above | same as above | same as above | 2026-12-20 |
| D1-CONTRACTOR | District 1 (Western MA) | 6 | 120 | On-call contract: structural repairs, emergency shoring, scour countermeasures | (blank) | Concrete placement only with cold-weather protection | 2027-02-28 |

`SOURCE` = `SIMULATED` on every row.

What this gives the simulation:
- Total nominal capacity is **640 crew-hours/week**: District 6 has 380 and District 1 has 260. Over 13 weeks that is **8,320 h**.
- Skill gating comes from `CAN_DO` / `CANNOT_DO` (free text, so it needs a hand-written mapping to work types, see 1.2).
- The winter rule covers the whole of a Dec–Feb quarter. In-house crews cannot do joint or deck-concrete work. Contractors can, with cold-weather protection.
- `BOOKED_THROUGH`: the D6 in-house crews are busy until 15 Jan 2027, about the first 6 of 13 weeks of a quarter starting 7 Dec. The D1 crews free up on 20 Dec. Both contractors are booked to 28 Feb 2027, which is almost the whole quarter. So "who is free when" is already in the data and gives the decision panel a real constraint.

### 1.2 `simulated_work_orders` (Simulated)

3,043 rows on 199 of the 200 bridges. `DATE_OPENED` runs 2021-12-01 → 2026-11-29 and the last `DATE_CLOSED` is 2026-12-03. By year: 50 (Dec 2021), 587, 621, 611, 628, 546 (2026 to date). That is about 152 orders and about 1,260 estimated hours per quarter.

**Status**

| Status | Orders | Est. hours |
|---|---|---|
| Closed | 2,784 | n/a (all have `DATE_CLOSED` and `ACTUAL_HOURS`) |
| Scheduled | 93 | 767 |
| Deferred - winter | 89 | 716 |
| Open | 77 | 635 |
| **Backlog (not closed)** | **259** | **2,118** |

At the observed overrun of about 1.10×, the backlog is about 2,330 actual hours, roughly 28% of one quarter's nominal crew capacity. Of the 153 orders opened since 1 Sep 2026, 56 are closed, 37 deferred for winter, 34 scheduled and 26 open.

**By category** (actual/est ratio and days-open use closed orders)

| Category | Orders | Mean est h | Mean actual h | Actual/est | Mean days open→closed |
|---|---|---|---|---|---|
| Routine | 1,689 | 4.7 | 5.2 | 1.09 | 19.4 |
| Repair | 892 | 9.7 | 10.8 | 1.11 | 18.6 |
| Preventive | 396 | 15.0 | 16.6 | 1.12 | 19.8 |
| Emergency | 66 | 40.0 | 44.6 | 1.11 | 1.6 |

**Work types**: 13 types, each with a single fixed `EST_HOURS` value (min = max). They work as a duration lookup table.

| Work type | Category | n | Est h | Mean actual h |
|---|---|---|---|---|
| Clean deck drains and scuppers | Routine | 663 | 4 | 4.3 |
| Sweep deck and remove debris at joints | Routine | 540 | 5 | 5.5 |
| Patch potholes on bridge deck | Repair | 395 | 8 | 8.9 |
| Remove graffiti | Routine | 206 | 3 | 3.4 |
| Reseal deck joint | Repair | 176 | 16 | 17.8 |
| Repair guardrail / bridge railing after collision | Repair | 169 | 12 | 13.5 |
| Remove debris at piers / upstream face | Routine | 168 | 8 | 8.6 |
| Seal deck cracks | Preventive | 156 | 12 | 13.8 |
| Install / replace signs | Repair | 152 | 4 | 4.3 |
| Clean and lubricate bearings | Preventive | 120 | 10 | 11.1 |
| Spot-paint corroded steel | Preventive | 120 | 24 | 25.9 |
| Clear vegetation from abutments and wingwalls | Routine | 112 | 6 | 6.4 |
| Emergency shoring / temporary repair | Emergency | 66 | 40 | 44.6 |

**By crew**

| Crew | Orders | Not closed | Est h total | Actual h total | Actual/est |
|---|---|---|---|---|---|
| D6-BRG1 | 655 | 18 open (+42 sched/deferred) | 5,579 | 5,564 | 1.08 |
| D6-BRG2 | 623 | 18 open | 5,143 | 5,152 | 1.11 |
| D6-BRG3 | 632 | 12 open | 5,122 | 5,191 | 1.10 |
| D6-CONTRACTOR | 595 | 12 open | 4,866 | 5,004 | 1.09 |
| D1-BRG1 | 131 | 4 open | 1,148 | 1,159 | 1.11 |
| D1-BRG2 | 149 | 4 open | 1,159 | 1,177 | 1.11 |
| D1-BRG3 | 127 | 4 open | 1,131 | 1,228 | 1.13 |
| D1-CONTRACTOR | 131 | 5 open | 1,042 | 1,005 | 1.12 |

D6 crews also serve the 10 District 4 bridges in Middlesex (177 orders).

**Seasonality (orders opened by calendar month, all years)**

| Month | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| All | 233 | 240 | 227 | 222 | 264 | 253 | 306 | 229 | 265 | 284 | 253 | 267 |
| Routine | 140 | 140 | 127 | 128 | 153 | 136 | 166 | 127 | 139 | 129 | 146 | 158 |
| Repair | 57 | 64 | 60 | 70 | 71 | 72 | 98 | 67 | 82 | 101 | 70 | 80 |
| Preventive | 32 | 29 | 39 | 19 | 34 | 39 | 36 | 29 | 36 | 45 | 31 | 27 |
| Emergency | 4 | 7 | 1 | 5 | 6 | 6 | 6 | 6 | 8 | 9 | 6 | 2 |
| Joint-related | 58 | 62 | 50 | 55 | 69 | 66 | 68 | 46 | 55 | 70 | 53 | 64 |
| Potholes | 20 | 34 | 24 | 34 | 30 | 34 | 44 | 28 | 35 | 35 | 39 | 38 |

Seasonality is weak: the busiest month (July, 306) is only about 1.35× the quietest (April, 222). The generator did not model much seasonality, so the simulation has to add its own winter effects, such as more potholes after freeze-thaw.

**Inconsistencies to handle**
- `D1-BRG3` has 127 work orders but **no row in the crews calendar**. Its capacity, size and skills are unknown.
- 49 closed "Reseal deck joint" orders were opened Dec–Mar, which conflicts with the in-house winter restriction. The simulation should enforce the calendar rule going forward and not learn from this history.
- `CAN_DO` is free text. It needs a fixed mapping. Joints → Reseal deck joint / Sweep at joints. Deck patching → Patch potholes / Seal deck cracks. Drains → Clean deck drains. Railing → Repair guardrail. Bearings cleaning → Clean and lubricate bearings. Signs → Install / replace signs. Contract only → Emergency shoring, Spot-paint corroded steel (structural steel). Graffiti, vegetation and pier debris are not listed for any crew and must be assumed open to in-house crews.

### 1.3 `public_storm_events` (Public, NOAA Storm Events)

6,992 Massachusetts rows from 2015-01 to 2026-08, in 851 distinct episodes. Of these, 3,615 are county rows (`CZ_TYPE`=C) and 3,377 are forecast-zone rows (`CZ_TYPE`=Z). Our 200 bridges fall in 4 counties: **Suffolk 126, Berkshire 38, Franklin 22, Middlesex 14** (10 in District 4, 4 in District 6). Matching zone rows to counties by name, the same way `lib/bridges.ts` does, gives **2,494 events**. Only 1,351 of them have a lat/lon point; the rest are county or zone polygons only.

**Event types in our 4 counties (top)**

| Type | n | Type | n |
|---|---|---|---|
| Thunderstorm Wind | 941 | Hail | 96 |
| Strong Wind | 334 | Drought | 57 |
| Winter Weather | 213 | Cold/Wind Chill | 52 |
| Flood | 174 | Extreme Cold/Wind Chill | 35 |
| Heavy Snow | 142 | Heat | 31 |
| High Wind | 118 | Coastal Flood | 24 |
| Flash Flood | 106 | Tropical Storm 11, Blizzard 9, Tornado 6, Frost/Freeze 6, Ice Storm 3 |
| Winter Storm | 98 | |

**By month (our 4 counties, all years)**

| Month | Total | Tstm wind | Strong wind | Winter wx | Flood | Heavy snow | High wind | Flash flood | Winter storm | Hail |
|---|---|---|---|---|---|---|---|---|---|---|
| Jan | 224 | 0 | 38 | 49 | 6 | 42 | 7 | 3 | 23 | 0 |
| Feb | 268 | 40 | 30 | 58 | 0 | 46 | 18 | 0 | 32 | 0 |
| Mar | 177 | 30 | 42 | 16 | 0 | 16 | 33 | 0 | 28 | 1 |
| Apr | 88 | 7 | 34 | 19 | 5 | 3 | 15 | 0 | 0 | 0 |
| May | 155 | 110 | 20 | 0 | 4 | 0 | 0 | 7 | 0 | 7 |
| Jun | 252 | 170 | 3 | 0 | 24 | 0 | 0 | 12 | 0 | 27 |
| Jul | 433 | 291 | 0 | 0 | 42 | 0 | 0 | 58 | 0 | 17 |
| Aug | 301 | 159 | 4 | 0 | 42 | 0 | 0 | 13 | 0 | 43 |
| Sep | 169 | 100 | 5 | 0 | 34 | 0 | 1 | 11 | 0 | 1 |
| Oct | 145 | 30 | 64 | 8 | 5 | 1 | 22 | 2 | 0 | 0 |
| Nov | 97 | 3 | 45 | 7 | 5 | 8 | 13 | 0 | 3 | 0 |
| Dec | 185 | 1 | 49 | 56 | 7 | 26 | 9 | 0 | 12 | 0 |

Statewide distinct episodes by month: Jan 96, Feb 87, Dec 77. For a Dec–Feb quarter that is about 23 statewide episodes per winter on average, which gives a usable per-week storm rate.

**By county (top types)**

| County | Events | Leading types |
|---|---|---|
| Middlesex | 880 | Tstm wind 329, Strong wind 128, Flood 107, Heavy snow 63, Hail 49 |
| Berkshire | 848 | Tstm wind 317, Winter weather 141, Strong wind 103, Cold/Wind chill 51, Winter storm 36 |
| Franklin | 490 | Tstm wind 228, Strong wind 68, Heavy snow 46, Winter weather 24, Flood 23 |
| Suffolk | 276 | Tstm wind 67, High wind 43, Strong wind 35, Flood 30, Coastal flood 24 |

Caveats: counts fall over time (2016: 315, 2024: 135, 2025: 142, 2026 partial: 92). Middlesex counts cover the whole county, not just its 14 bridges. Zone rows such as "Northern Berkshire" are matched to the whole county, which over-includes.

### 1.4 `derived_bridges`: fields useful for the simulation

| Field | Coverage / range | Use in simulation |
|---|---|---|
| `LAT_016` / `LONG_017` | 200/200 (DMS, decoded in `lib/bridges.ts`) | Node positions; crew routing endpoints |
| `ADT_029` | 200/200; min 0, p25 2,451, median 12,413, p75 30,517, p90 52,193, max 177,033 (I-93 at Theatre Access Rd); mean 21,887; 21 bridges ≥ 50k, 37 < 1k | Hotspot weight, closure impact (vehicle-hours of delay) |
| `YEAR_ADT_030` | 2015–2025; some 0 | Shows ADT age |
| `FUTURE_ADT_114` / `YEAR_OF_FUTURE_ADT_115` | Mean D6 58,744, D1 3,895, D4 38,923; year mostly 2031–2032 (166) but 14 are 0, 3 are "21", 1 each 2008/2011 | Optional growth factor; clean the bad years first |
| `PERCENT_ADT_TRUCK_109` | Mean 6.2% (D6), 7.4% (D1), 7.7% (D4) | Truck share for delay cost and lane-closure risk |
| `TRAFFIC_LANES_ON_028A` | 1 lane: 25, 2: 108, 3: 16, 4: 35, 5: 5, 6: 6, 7: 1, 8: 4 | Lanes left open during work, capacity cut |
| `DETOUR_KILOS_019` | D6 mean 2.7 km (max 8), D1 mean 17.8 km (max 199), D4 2.0; 21 bridges at 0; 4 bridges at 199 | Detour cost of a full closure. **199 is the NBI sentinel for no or very long detour**: cap it or flag it, don't average it |
| `HIGHWAY_DISTRICT_002` | 01: 60, 04: 10, 06: 130 | Crew assignment (D4 bridges use D6 crews, as in the work orders) |
| `COUNTY_CODE_003` | 025 Suffolk 126, 003 Berkshire 38, 011 Franklin 22, 017 Middlesex 14 | Joins to storm events and weather zones |
| `CLUSTER` | Greater Boston 140 (28 Poor), Western MA 60 (11 Poor) | Map framing (two clusters about 150 km apart) |
| Also present | `BRIDGE_CONDITION`, `SCOUR_CRITICAL_113`, `OPEN_CLOSED_POSTED_041`, `DECK_AREA`, `STRUCTURE_LEN_MT_049`, `MIN_VERT_CLR_010` | Flood risk for scour-critical bridges, quantities for pricing, routing for over-height loads |

### 1.5 `derived_unit_costs` (Derived from real bid tabs)

553 pay items from three 2026 MassDOT bridge **replacement** contracts:

| Project | District | Bid open | Items | Σ(qty × low bid) |
|---|---|---|---|---|
| 608634 Deerfield D-06-001, Upper Rd over Deerfield R. | 2 | 30 Jun 2026 | 157 | $21.6M |
| 612159 Bernardston B-10-001, Rt 10 over Fall R. | 2 | 06 Oct 2026 | 227 | $31.8M |
| 612184 Revere R-05-015, Revere Beach Pkwy over Broadway | 4 | 29 Sep 2026 | 169 | $17.9M |

Pay items that can price simulated maintenance or traffic control (low-bid unit; ranges across the three contracts):

| Need | Item | Unit | Low bid |
|---|---|---|---|
| Pothole / deck patch | 451 HMA for patching | TON | $200–339 |
| | 472 Temporary asphalt patching | TON | $200–345 |
| Joint / crack sealing | 482.31 Sawing and sealing joints in asphalt pavement at bridge | FT | $45 |
| | 453 HMA joint adhesive | FT | $1–2 |
| Railing after collision | 620.12/620.13 Guardrail TL-2/TL-3 single faced | FT | $32–45.5 |
| | 628.24 Transition to bridge rail | EA | $5,888–7,000 |
| Bearings | 913.21 Anchor bolt corrective action at bearings | EA | $2,500 |
| Emergency shoring | 950.11 Temporary shoring | EA | $5,500 (office est. $20k, avg other bids $50k) |
| | 106.88 Jacking and shoring | EA | $10,000 |
| Painting | 961.201 Clean (full removal) and paint steel bridge | LS | $1.62M (one bridge) |
| Drains | 227.3 Removal of drainage structure sediment | CY | $165–1,000 |
| Signs | 847.1 / 848.1 sign supports; 874.2 traffic sign removed and reset | EA | $250–500 |
| **Work-zone traffic control** | 850.41 Roadway flagger | HR | $75 (one bid lists $1) |
| | 856 / 856.096 Arrow board | DAY | $12–20 |
| | 856.12 Portable changeable message sign | DAY | $25–35 |
| | 852 Safety signing for traffic management | SF | $37–46 |
| | 748 Mobilization | LS | $535k–900k (replacement scale) |

No labour-rate item exists for in-house crews, and there is no police-detail item. The data has no unit cost for "crew-hour", "sweep deck", "remove graffiti" or "clean drains".

### 1.6 `templates/PUBLIC_massdot_schedule_templates`

Two PDFs: `typical_bridge_state_ROW.pdf` (16 pages, 451 tasks, read in full) and `typical_bridge_municipal_ROW.pdf` (not parsed: no PDF text tool or poppler on this machine).

The state-ROW template is a **project development (design-to-advertise) schedule**, not a maintenance schedule. PRC approval 4/3/2023 → Construction NTP 12/29/2026, about **3.7 years**. Durations it gives:
- Typical review cycles take 30 days (e.g. 25% review 7/26–10/23/2024 = 90 days; 100% review 30 days; PS&E review 15 days).
- Advertise → bid opening: 9/19 → 10/27/2026 (≈ 5 weeks). Bid opening → construction NTP: ≈ 9 weeks.
- Permits: 401 WQC duration 1 year, USCG permit 1 year, Chapter 91 license 1 year, MESA permit 1 year.
- ROW acquisition: 7/2024 → 9/2026.

For a 13-week quarter, the only usable pieces are the **bid → NTP** lag (about 14 weeks from advertise to NTP). It says that any contract work the engineer approves cannot start inside the same quarter unless it goes to the on-call contractor. That supports the "in-house vs on-call vs capital project" split in the decision panel. There are **no construction-phase durations** (e.g. days to reseal a joint) in either template.

---

## 2. Gaps and assumptions

| Need | In data? | What the simulation must assume or source (label Simulated) |
|---|---|---|
| Hour-of-day / day-of-week / month traffic profile | No. ADT is an annual average | Apply MassDOT TCDS-style seasonal and day-of-week factors (external: [MassDOT Traffic Volume and Classification](https://www.mass.gov/traffic-volume-and-classification)), or a fixed generic curve with a note. Winter factor < 1, holiday peaks |
| Traffic hotspots / congestion | No speeds, no incidents | Derive "hotspot score" = ADT × lanes-closed share × truck %, shown as Simulated. Real speeds would come from the [Roadway travel time dashboard](https://www.mass.gov/info-details/roadway-travel-time-dashboard) / Mass511, which are out of scope |
| Holidays | No | Compute MA state holidays for the quarter from fixed rules (Christmas, New Year, MLK Day, Presidents Day). This is a deterministic calendar, not invented data, but label the effect as Simulated |
| Parades / festivals / event footprints | No | Fully synthetic (e.g. First Night Boston on 31 Dec as a buffered polygon around Back Bay/Downtown). Must carry the Simulated label and a "scenario" tag |
| Weather for the future quarter | Only history (2015–2026) | Resample historical Dec–Feb episodes per county (bootstrap by month with seeded RNG). Footprint = county or zone polygon (needs a **county boundary GeoJSON**, from external MassGIS or Census TIGER, not in `data/`) |
| Freeze-thaw cycles | Only 6 Frost/Freeze + 87 cold/wind-chill events | Assume a freeze-thaw rate driving pothole generation (Simulated) |
| Road network for crew movement | No | Option A: straight-line or great-circle paths between bridges (honest, simple). Option B: OSRM or Valhalla routing (external service; adds a dependency). Travel time = distance / assumed speed (e.g. 40 km/h urban, 60 km/h rural) |
| Crew depots / yard locations | No | Assume one depot per district (e.g. centroid of each cluster) and label it Simulated |
| D1-BRG3 capacity | Missing from calendar | Assume 60 h/wk, size 3, same skills as D1-BRG2, and flag it in the UI |
| Daily crew shift, travel overhead | No | Assume 8 h shifts, 5 days; travel counts against hours |
| Weather impact on work | No | Rule: no outdoor work on days with Heavy Snow / Winter Storm / Blizzard / Ice Storm in the bridge's county; Flood days trigger post-flood scour checks on bridges with `SCOUR_CRITICAL_113` ≤ 3 |
| Cost of in-house work | No labour rates | Use pay items from 1.5 for materials and traffic control; labour rate must be an assumed constant shown in the UI |
| New work arrivals | History only | Poisson by work type using the per-quarter historical rate (≈ 152 orders per quarter, mix from 1.2) |
| Construction durations | No | Use `EST_HOURS` × the observed actual/est ratio (1.09–1.13), with seeded noise |
| Storm data for Dec 2026–Feb 2027 itself | No (data ends 2026-08) | Synthetic by design |

---

## 3. Recommended map layers

Draw order is bottom to top. Everything except the basemap and real bridge points carries "Simulated" in the legend and tooltip.

| # | Layer | Source data | Layer type | Encoding |
|---|---|---|---|---|
| 1 | Basemap | Carto Positron / Dark Matter (already used) | MapLibre style | Neutral; no change |
| 2 | Weather footprints (snow, ice, flood, wind) | `public_storm_events` resampled per county per day → county/zone polygons (external boundary GeoJSON) | MapLibre `fill` + `line` on one GeoJSON source; active state via **`feature-state`** (`active`, `severity`) | Fill opacity 0–0.25 by severity; hatch-like outline per type. Text label in the legend per type ("Snow, Simulated"). Neutral blues/greys, never the priority orange |
| 3 | Event footprints (holidays, parades, festivals) | Synthetic scenario file (Simulated) | MapLibre `fill` + `line` (dashed), filter by `startWeek <= t < endWeek` | Dashed outline, light neutral fill, text label with name and dates |
| 4 | Traffic hotspots | 200 bridges × hourly/daily factor × ADT × lanes closed | MapLibre **`heatmap`** (`heatmap-weight` does not take `feature-state` in the Mapbox/MapLibre property tables (verify against the style spec when building), so use a property updated with `setData`) at low zoom, fading to circles at zoom ≥ 10 | Sequential single-hue ramp (neutral → dark). Weight = delay index 0–1. Heatmap opacity zoom-interpolated 1 → 0 between z9–z11 |
| 5 | Work sites (work in progress) | Simulated schedule: active work orders at time t | MapLibre `circle` + `symbol` (lucide-derived SDF icon or text glyph) on the bridge point; state by `feature-state` (`working`, `progress`) | Ring around bridge; progress as text "6/16 h". Lane closure count in tooltip |
| 6 | Crew paths (trails) | Simulated crew itineraries: depot → bridge → bridge, timestamps relative to quarter start (seconds) | **deck.gl `TripsLayer`** via `MapLibreOverlay` (interleaved, `beforeId` below labels) | One neutral colour per district; `trailLength` ≈ 6 h of sim time; `fadeTrail` true |
| 7 | Crew heads (agents) | Same itineraries, interpolated position at t | deck.gl `ScatterplotLayer` (or `IconLayer`) with `updateTriggers` on time, **or** MapLibre `circle` with `setData` of 7–8 points per frame (cheap) | Filled circle with crew ID label; hollow when idle or travelling |
| 8 | Bridges (existing) | `derived_bridges` + priority score (real) | MapLibre `circle` (existing `bridge-map.tsx`) | Unchanged: priority bands; condition word in tooltip |
| 9 | Selection / plan highlight | Decision panel state | MapLibre `circle` with `feature-state` `selected`/`inPlan` | `--priority` orange ring, the one accent; nothing else uses orange |

Why this mix: MapLibre covers polygons, heatmap and points with what the app already ships (`react-map-gl/maplibre`, maplibre-gl ^6.21). deck.gl is added only for trails, where `TripsLayer` does GPU-side time filtering that would otherwise need per-frame LineString slicing. **If we want zero new dependencies**, layer 6 can be a MapLibre `line` with `line-gradient`/`line-progress` or a per-frame `setData` of sliced paths. That is fine for 8 crews.

---

## 4. Time slider and animation architecture

### 4.1 Model

- **Sim clock**: integer minutes from quarter start (Mon 7 Dec 2026 00:00 → 13 weeks = 131,040 min). Store all timestamps relative to it. deck.gl stores TripsLayer timestamps as 32-bit floats, so absolute epoch values lose precision ([TripsLayer docs](https://deck.gl/docs/api-reference/geo-layers/trips-layer)).
- **Seeded and deterministic**: one PRNG (e.g. mulberry32, 32-bit state, fine for non-crypto simulation) seeded from a scenario seed shown in the UI. Same seed + same plan gives the same quarter, so the engineer's sign-off log can store `{seed, planHash}` and replay exactly. mulberry32 has known distribution gaps ([discussion](https://gist.github.com/tommyettinger/46a874533244883189143505d203312c)), which is acceptable here.
- **Precompute, then scrub**: run the whole 13-week sim once (discrete-event: work arrivals, weather days, crew dispatch, travel, work, completion) and emit:
  - `itineraries[crew]`: path + timestamps (for TripsLayer),
  - `events[]`: `{t0, t1, kind, geometryRef}` for weather/events/work sites,
  - `daily snapshots[91]`: backlog hours, crew utilisation, closures. These feed the KPI tiles and shadcn charts.
  The slider then only **looks up** state at t (binary search on sorted intervals). It never re-simulates, so scrubbing backwards is free.
- **Re-run on plan change**: when the engineer edits the plan (decision panel), re-run the sim with the same seed and the new plan, then diff the two runs ("backlog −14%, 3 fewer closures in the Christmas week").

### 4.2 Where it runs

- **Web Worker** (`new Worker(new URL("./sim.worker.ts", import.meta.url))` in a client component). A 13-week, 8-crew, about 400-task sim is small (milliseconds to low hundreds of ms), but a worker keeps typing and slider input responsive and allows "run 50 seeds" for a spread.
- Send results as **typed arrays with transferables** (`postMessage(msg, [buf])`). Transfers are zero-copy; the sender's buffer becomes length 0 ([MDN Transferable objects](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects), [Chrome blog](https://developer.chrome.com/blog/transferable-objects-lightning-fast)). Typed-array views are not transferable themselves; transfer `.buffer`.
- Optionally **stream** weekly chunks (`{week, snapshot}`) so the map can start playing before the run finishes.
- Inputs come from server code: a route handler reads `node:sqlite` (read-only) and returns the bridges, crews, backlog and storm-month rates as JSON. The worker never touches SQLite.

### 4.3 Playback UI

- shadcn `Slider` (13 weekly ticks with day steps), Play/Pause `Button` (lucide `Play`/`Pause`), speed select (1 day/s, 1 week/s), week label in mono (`Wk 3 · 21–27 Dec`), and a small strip under the slider marking holidays, storms and events as ticks with text labels.
- Animation loop: `requestAnimationFrame` advances `simTime` only while playing. React state is updated at most once per frame. Map sources are updated imperatively through `mapRef` (`getSource(id).setData`, `setFeatureState`) and not through React re-renders of `<Source data>`.
- **Accessibility**
  - Never autoplay. If it ever does, WCAG 2.2.2 requires pause/stop for motion lasting > 5 s ([W3C Understanding 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)).
  - With `prefers-reduced-motion: reduce` ([MDN](https://developer.mozilla.org/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion), [web.dev](https://web.dev/articles/prefers-reduced-motion)), play steps one day per tick with no interpolation and no trails (`fadeTrail` off / trailLength 0), and the map camera does not fly.
  - Slider is keyboard operable (arrow = 1 day, PageUp/Down = 1 week, Home/End). `aria-valuetext` says "Week 3, Monday 21 December 2026". A polite live region announces discrete changes only ("Snow, Berkshire County, Simulated").
  - A text "What happens this week" list beside the map shows the same information as the animation.

### 4.4 Decision panel tie-in

The plan is a list of `{workOrderId | newTask, crew, week}`. Crews "respond" with rule-based checks, not an LLM. Each check reads the data:
- skill (`CAN_DO`), winter restriction, `BOOKED_THROUGH`, weekly hours left, storm days in the county.
- Each conflict comes back with a short reason string, for example "D6-BRG1 booked until 15 Jan" or "Joint work blocked Dec 1–Mar 31 (in-house)".

The engineer approves via the existing sign-off control. The log stores seed, plan hash, approver and timestamp.

---

## 5. Performance notes

- Scale is tiny: 200 bridges, 7–8 crews, about 250–400 tasks per quarter, 4 counties of weather polygons. Any approach is fast. The main risk is React re-render churn, not GPU load.
- **MapLibre `setData`** replaces the whole GeoJSON and re-tiles in the worker. That is fine for 8 crew points per frame. For larger sources, `GeoJSONSource.updateData(diff)` applies incremental changes but needs unique feature IDs or `promoteId` ([GeoJSONSource API](https://maplibre.org/maplibre-gl-js/docs/API/classes/GeoJSONSource/)). The official "animate a point along a route" example uses `setData` + `requestAnimationFrame` ([MapLibre example](https://maplibre.org/maplibre-gl-js/docs/examples/animate-point-along-route/)).
- **`feature-state`** is the cheapest way to toggle active, selected or severity without re-uploading geometry. It is allowed only in **paint** properties (not layout or filter) and needs feature `id` or `promoteId` ([style spec, expressions](https://maplibre.org/maplibre-style-spec/expressions/)). Use it for weather or event polygons switching on and off over time and for work-site rings.
- **Heatmap**: weight from a property via `interpolate`; zoom-driven intensity, radius and opacity, handing off to circles at higher zoom ([MapLibre heatmap example](https://maplibre.org/maplibre-gl-js/docs/examples/heatmap-layer/)). Since `feature-state` cannot drive heatmap weight, update the weight property with `setData` once per **sim day**, not per frame.
- **deck.gl with MapLibre 6**: use `MapLibreOverlay` from `@deck.gl/maplibre` (the docs name it for MapLibre v4.5.1, v5 and v6), mounted with `useControl` from `react-map-gl/maplibre`, `interleaved: true` (needs WebGL2) ([deck.gl: Using with MapLibre](https://deck.gl/docs/developer-guide/base-maps/using-with-maplibre), [MapLibre API overview](https://deck.gl/docs/api-reference/maplibre/overview)). react-map-gl 8 supports MapLibre ≥ 4 via the `/maplibre` endpoint ([react-map-gl upgrade guide](https://visgl.github.io/react-map-gl/docs/upgrade-guide)). deck.gl 9.3 notes MapLibre v5 globe support in all three integration modes ([What's New](https://deck.gl/docs/whats-new)). **Verify by install**: pin `deck.gl@^9.3` (or the latest 9.x) and check the peer dependencies against `maplibre-gl@^6.21` and `react-map-gl@^8.1.3` before building. The MapLibre 6 worker is already served from `/maplibre/maplibre-gl-worker.mjs`, which deck.gl does not affect.
- Bundle: deck.gl adds a few hundred kB gzipped for core + layers + geo-layers. Lazy-load the simulation view with `next/dynamic` (`ssr: false`) so the Overview page does not pay for it.
- Colour: MapLibre paint cannot read CSS variables (the existing `resolvePalette()` handles this). deck.gl colours are RGBA arrays, so reuse the same resolver.
- Keep simulated layers in separate sources so a "Hide simulated" toggle is one `setLayoutProperty(..., 'visibility', 'none')` per layer.

---

## 6. Reference examples (operations dashboards)

- **Mass511** (MassDOT traveller info): map with incident, construction, weather and closure icons plus cameras and speeds. This is the visual vocabulary engineers already know ([App Store listing](https://apps.apple.com/us/app/mass511/id1640577370), [Cape Cod Commission on Mass511](https://capecodcommission.org/our-work/real-time-traffic)).
- **MassDOT Roadway travel time dashboard** ([mass.gov](https://www.mass.gov/info-details/roadway-travel-time-dashboard)) and **MassDOT developer data** (cameras at 1 frame/120 s, a WZDx work-zone feed with API key) ([mass.gov highway data for developers](https://www.mass.gov/info-details/highway-data-for-developers)). The WZDx schema is a good shape for our simulated "work site" records.
- **FHWA Virtual TMC guidelines** (FHWA-HOP-14-016): concept of operations for TMC functions ([ops.fhwa.dot.gov](https://ops.fhwa.dot.gov/publications/fhwahop14016/index.htm)).
- **FHWA hybrid/digital twin for traffic modelling** (FHWA-HRT-22-089): a digital twin for scenario testing and mitigation strategies. This is the framing for "propose plan → simulate → compare" ([PDF](https://highways.dot.gov/sites/fhwa.dot.gov/files/FHWA-HRT-22-089.pdf)).
- Federal requirement for real-time system management information programs: 23 CFR 511 (via [FHWA traffic info MA](https://www.fhwa.dot.gov/Trafficinfo/ma.htm)).

## 7. References

- deck.gl: Using with MapLibre: https://deck.gl/docs/developer-guide/base-maps/using-with-maplibre
- deck.gl: MapLibre module overview: https://deck.gl/docs/api-reference/maplibre/overview
- deck.gl: MapboxOverlay (Mapbox only): https://deck.gl/docs/api-reference/mapbox/mapbox-overlay
- deck.gl: TripsLayer: https://deck.gl/docs/api-reference/geo-layers/trips-layer
- deck.gl: What's New (9.3, MapLibre v5): https://deck.gl/docs/whats-new
- Google Maps + deck.gl TripsLayer animation loop: https://developers.google.com/maps/documentation/javascript/examples/deckgl-tripslayer
- react-map-gl upgrade guide (v8, MapLibre endpoint): https://visgl.github.io/react-map-gl/docs/upgrade-guide
- MapLibre: animate point along route: https://maplibre.org/maplibre-gl-js/docs/examples/animate-point-along-route/
- MapLibre: animate a line: https://maplibre.org/maplibre-gl-js/docs/examples/animate-a-line/
- MapLibre: heatmap layer: https://maplibre.org/maplibre-gl-js/docs/examples/heatmap-layer/
- MapLibre: GeoJSONSource (setData / updateData): https://maplibre.org/maplibre-gl-js/docs/API/classes/GeoJSONSource/
- MapLibre style spec, expressions (feature-state): https://maplibre.org/maplibre-style-spec/expressions/
- MDN: Transferable objects: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
- MDN: Worker.postMessage: https://developer.mozilla.org/en/docs/web/api/worker/postmessage
- Chrome: Transferable objects, lightning fast: https://developer.chrome.com/blog/transferable-objects-lightning-fast
- mulberry32 notes: https://gist.github.com/tommyettinger/46a874533244883189143505d203312c ; TC39 seeded random proposal: https://tc39.es/proposal-seeded-random
- MDN: prefers-reduced-motion: https://developer.mozilla.org/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion
- web.dev: prefers-reduced-motion: https://web.dev/articles/prefers-reduced-motion
- W3C: Understanding SC 2.2.2 Pause, Stop, Hide: https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html
- MassDOT: Traffic volume and classification: https://www.mass.gov/traffic-volume-and-classification
- MassDOT: Highway data for developers: https://www.mass.gov/info-details/highway-data-for-developers
- MassDOT: Roadway travel time dashboard: https://www.mass.gov/info-details/roadway-travel-time-dashboard
- FHWA: Virtual TMC guidelines: https://ops.fhwa.dot.gov/publications/fhwahop14016/index.htm
- FHWA: Hybrid twin traffic modelling (HRT-22-089): https://highways.dot.gov/sites/fhwa.dot.gov/files/FHWA-HRT-22-089.pdf
