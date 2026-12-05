# 10. Work-zone traffic: capacity, diversion, road-user cost, TomTom

What the Live view's traffic engine (`web/src/lib/traffic/`) computes, where each number comes from, and how sure we are of it. Every constant is shown in the UI as "Assumed" with its source. Outputs are "Modelled"; TomTom values are "Live · TomTom".

Verification key: **[checked]** = I opened the source and read the value. **[secondary]** = read from another agency's copy of the source. **[not checked]** = search snippet, memory, or judgement; do not quote as authoritative.

## 1. Model in one page

Per direction, per hour (deterministic input-output queue, 1-hour steps, two passes so the overnight queue carries over):

```
A(h)   = ADT_029 x DOW[day] x H[day][h] x share(dir)         demand, veh/h
fHV    = 1 / (1 + P_T (E_T - 1)),  P_T = Item 109 / 100, E_T = 2.0
C      = lanes_open x c_wz (pc/h/ln) x fHV                     capacity, veh/h
w(h)   = (Q(h-1) + max(0, A - C)/2) / C x 60                   expected queue wait, min
p(h)   = 1 / (1 + exp(-0.25 (w - t_detour)))                   binary logit: divert vs wait
Div(h) = min(A, p x max(0, Q(h-1) + A - C))                    only the excess diverts
S(h)   = min(C, Q(h-1) + A - Div);   Q(h) = Q(h-1) + A - Div - S
Delay  = (Q(h-1) + Q(h)) / 2  veh-h
detour v/c = Div / spare(h),  spare(h) = C_det x (1 - u_peak x background(h))
system v/c = max(bridge v/c after diversion incl. queue, detour v/c)
verdict on peak system v/c: <= 0.85 holds, <= 1.0 strained, > 1.0 fails
RUC/day = Delay x VOT_mix + Div_day x (detour_km x VOC_mix + t_detour x VOT_mix)
```

Closure types (Item 28A lanes, Item 102 direction): `shoulder` = all lanes, x0.95; `one-lane` = one lane closed in the heavier direction (55% share); on a two-lane two-way bridge that leaves one lane for both directions (flagger/temporary signal, 1,100 veh/h total); `half-width` = both directions share the remaining half (crossover); `full` = everything diverts. Item 102 = 3 (one-lane bridge) makes any lane closure a full closure.

## 2. Work-zone capacity

- **HCM 2010 Exhibit 10-14** (as reproduced in FHWA-HOP-13-042, ATDM analysis guide, Appendix D) **[checked]**: average short-term freeway work-zone capacity 1,400 / 1,450 / 1,500 veh/h/ln with 1 / 2 / 3 lanes open (ranges 950-2,000), equal to **1,590 / 1,650 / 1,710 pc/h/ln** at 5% heavy vehicles. Capacity adjustment factors vs a 2,300 pc/h/ln base: 0.68 / 0.70 / 0.72 / 0.74 / 0.77 for 1-5 lanes open. SHRP 2-L08 (HCM 6th ed. basis) factors vs 2,250 pc/h/ln: 2→1 0.62, 3→2 0.64, 4→3 0.67. https://ops.fhwa.dot.gov/publications/fhwahop13042/appd.htm
  - **Used:** the pc/h/ln row (1,590/1,650/1,710) for freeway classes (Item 26 = 01, 11, 12), times fHV from Item 109.
- **Krammes & Lopez (1994), TRR 1442**: recommends 1,600 pc/h/ln for all short-term freeway lane-closure layouts, adjusted for work intensity, heavy vehicles and ramps **[not checked: snippet only]**. Consistent with the HCM values above.
- **HCM 7th edition Chapters 10/25**: I could not open the HCM (paywalled). The 7th ed. work-zone method (from SHRP 2-L08) predicts capacity from lane-closure severity, lateral distance, area type, day/night and heavy vehicles **[not checked]**. We did not implement it; the HCM 2010 table is the checked substitute.
- **Non-freeway roads**: no HCM work-zone capacity for interrupted flow. Used 0.85 x base per open lane **[judgement]**.
- **Shoulder closure** x0.95 and **one lane for both directions** 1,100 veh/h total **[judgement, not checked]**.
- **State practice for context [not checked against the documents]**: Ohio bars a freeway lane closure in an hour when per-lane volume exceeds 1,000-1,490 veh/h; Missouri recommends off-peak/night work when volume exceeds 75-80% of open-lane capacity; Maryland uses HCM plus a Lane Closure Severity Index. **MassDOT**: the Highway Division's lane-closure guidance and the 2006 Project Development & Design Guide Chapter 17 (exhibit of measured work-zone capacities) exist on mass.gov, but mass.gov blocks automated fetches (HTTP 403), so no MassDOT number is used. 01-traffic-events.md notes MassDOT's standard 9:00-15:30 weekday work window.

## 3. Base capacity by Item 26 and Item 28A [judgement, HCM-style]

| Item 26 | pc/h/ln |
|---|---|
| 01, 11, 12 freeway | 2,200 (HCM basic freeway is 2,200-2,400 by free-flow speed) |
| 02 rural principal arterial | 2,000 multilane, 1,700 two-lane (HCM two-lane highway 1,700 pc/h per direction) |
| 06, 07 rural minor arterial / major collector | 1,700 |
| 08, 09 rural minor collector / local | 1,500 |
| 14, 16 urban arterials | 1,000 (1,900 saturation flow x g/C ~0.5) |
| 17, 19 urban collector / local | 800 |

## 4. Hourly demand from ADT

- **FHWA Traffic Monitoring Guide 2022, Appendix J [checked]**: no national hourly table. Figures show urban weekday peaks at 7-8 am and 4 pm, weekend single peak around noon-1 pm, rural routes without two peaks. Day-of-week/AADT (Fig. J-4): urban rises from ~0.7 Sunday to ~1.2 Friday; rural ~1.0 with a slight Saturday dip. Glossary: D-factor near 50% for urban-centre roads. https://www.fhwa.dot.gov/policyinformation/tmguide/tmg_2022/appendix-j.cfm
- **Used**: our own 24-hour shapes that follow those patterns (urban weekday peak hour 7.6-7.8% of the day, i.e. a K-factor in the usual 8-10% range after the weekday factor). Day factors: urban weekday 1.08 / Sat 0.86 / Sun 0.73 (Batterman et al. 2015, cited in 01-traffic-events.md and SIMULATION_PLAN 3.2); rural 1.01 / 0.97 / 0.98 (read off TMG Fig. J-4). Directional split 55/45 for Item 102 = 2. **These are assumptions, not counts**; a MassDOT MS2 continuous-count station per factor group would replace them.
- **Trucks**: Item 109 percent, PCE 2.0 (HCM level terrain) **[not checked against HCM text]**. Default 5% if blank.
- No ADT growth is applied; counts older than 2015 (Item 30) are flagged.

## 5. Diversion and queues

- **Ullman (TTI 1108)** **[snippet]**: on Texas urban freeway lane closures a considerable share of drivers diverted once a queue formed; queues and delay levelled off soon after, at sites where demand was only 10-20% above capacity.
- **QuickZone (FHWA)** **[snippet]**: urban diversion starts only when the queue reaches the diversion point; rural diversion requires the alternate to be faster.
- **Wisconsin route-choice studies** **[snippet]**: binary logit models; stated-preference data overestimate diversion, so they were recalibrated to field counts (~10% diversion observed with traveller information).
- **Kwon & Park, MnDOT (MN/RC 2016-12)** **[snippet]**: diversion models for 2-to-1 freeway closures only.
- **Used**: a binary logit on (expected queue wait - detour time), theta = 0.25 per minute **[judgement]**, applied only to the vehicles that would join a queue (QuickZone rule). Spare capacity on the detour: 900 veh/h/lane urban at 85% background use at its own peak, 1,500 rural at 35%; 2 lanes/direction for freeway detours, else 1 **[judgement; NBI has no detour capacity]**. Detour queues are not modelled; when diverted traffic exceeds the spare capacity, a note says delay is understated.
- **Deterministic queuing**: FHWA-HOP-12-005 Example 2.2 compares hourly volume with work-zone capacity (2,554 veh/h, 2 of 3 lanes open) and accumulates queued vehicles hour by hour **[checked]**. The report defines queue delay in words; the input-output equation above is the standard form (also Jiang & Adeli 2003; Chien, Tang & Schonfeld 2002, cited in 01-traffic-events.md).
- Queue length: 7.5 m per car, 18 m per truck, spread over the approach lanes **[judgement]**.

## 6. Road-user cost

- **FHWA-HOP-12-005 (Mallela & Sadasivam 2011), Section 2 [checked]**: detour delay = detour length / detour speed - normal length / upstream speed (Ex. 2.2: 3.0 mi at 40 mph vs 2.0 mi at 55 mph = 2.32 min/veh). 2010-dollar VOT examples: passenger car local personal $19.85/veh-h (AVO 1.67), weighted car $21.89, single-unit truck $23.06, combination $29.65. https://ops.fhwa.dot.gov/wz/resources/publications/fhwahop12005/sec2.htm
- NBI Item 19 is already the *additional* travel, so detour time = Item 19 km / detour speed (40 km/h urban, 60 km/h rural) [judgement]; with TomTom it is detour route minus normal route.
- **Unit values used (2024 $)** **[secondary]**: USDOT BCA Guidance values as tabulated in Caltrans' *Cal-B/C federal comparison of value matrix 2026*: personal travel $21.80 per person-hour, truck $37.20 per vehicle-hour, VOC $0.505/mile light-duty and $1.23/mile commercial truck. The USDOT PDFs (2025 Update II, 2026 Update) return HTTP 403 to automated fetches, so these were not read from the USDOT original; check them by hand. Occupancy 1.67 from FHWA-HOP-12-005 [checked] (USDOT's own light-duty occupancy may be lower).
- **Project constants**: SIMULATION_PLAN 3.2 and 01-traffic-events.md give the method but no dollar values. `src/lib/sim/engine.ts` uses $25/veh-h and $0.37/veh-km without a source. Shared code now lives in `src/lib/traffic/cost.ts` (`roadUserCostPerDay`) and `cost-core.ts`, so other pages can use the same numbers.
- Not included: speed-reduction delay through the zone, VOC from speed changes/idling, crash and emission costs.

## 7. TomTom APIs (server side only; key `TOMTOM_API_KEY`)

| API | Use | Format [checked in docs] |
|---|---|---|
| Traffic Flow Segment Data v4 | Speed, free-flow speed, travel times, confidence, roadClosure and the matched segment geometry at the bridge; bearing comes from that geometry | `GET /traffic/services/4/flowSegmentData/{absolute\|relative\|relative0...}/{zoom}/json?point=lat,lon&unit=KMPH` |
| Routing v1 calculateRoute | Normal route and detour between two on-road points ~1.5 km either side; detour uses `avoidAreas` with a box around the bridge | `POST /routing/1/calculateRoute/{lat,lon:lat,lon}/json?traffic=true`, body `{"avoidAreas":{"rectangles":[{"southWestCorner":{latitude,longitude},"northEastCorner":{...}}]}}`; at most 10 rectangles, each up to ~160 x 160 km; response `summary.lengthInMeters`, `travelTimeInSeconds`, `legs[].points` |
| Traffic Flow raster tiles v4 | Map overlay through our proxy | `GET /traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?tileSize=256`; `thickness` is invalid with relative0 (400); TomTom sends `Cache-Control: private/no-cache/max-age=0`, adjacent tiles fetched far apart can look patchy |

Docs: https://docs.tomtom.com/traffic-api/documentation/traffic-flow/flow-segment-data , https://docs.tomtom.com/traffic-api/documentation/traffic-flow/raster-flow-tiles , https://docs.tomtom.com/routing-api/documentation/routing/calculate-route

**Free tier [secondary]**: TomTom's pricing page lists 2,500 non-tile and 50,000 tile requests per day free (Freemium). Some third-party pages describe monthly allowances instead; check the dashboard. One scenario with a key costs 3 non-tile requests (flow + 2 routes), so ~800 uncached scenarios per day.

**Caching and storage terms [not checked]**: the terms page (docs.tomtom.com/legal/terms-and-conditions) did not render for the fetcher, so I could not read the clauses on caching, storage or attribution. TomTom's tile responses ask for no caching. Until someone reads the terms: in-memory only, 5-minute TTL, nothing written to disk or the database, browser `max-age=60` on tiles, and "Live · TomTom" with fetch time in the UI.

## 8. Gaps

1. HCM 7th ed. work-zone method not implemented (HCM 2010 table used).
2. No MassDOT capacity or lane-closure numbers (mass.gov blocked).
3. Hourly and day-of-week factors are shaped by hand, not taken from MassDOT count stations.
4. Detour capacity and background load are assumptions; detour queues are not modelled.
5. USDOT unit costs come from a secondary copy; occupancy is from 2011.
6. TomTom caching/storage terms not read.
7. The avoid box can also block the road under the bridge; the normal route may not cross the bridge (flagged when it passes >100 m away).
