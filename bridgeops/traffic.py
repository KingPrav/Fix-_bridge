"""Traffic layer for BridgeOps: where each bridge is, how much traffic a lane closure there diverts, which way that
traffic goes (the detour), and which days are off limits (holidays and holiday travel days).

  python traffic.py <grokathon data/bridges dir> --zones board_week_2026-12-07.json --out traffic.json [--no-route]

Sources
  - NBI 2025 (DERIVED_bridges.csv): LAT_016 / LONG_017, ADT_029, TRAFFIC_LANES_ON_028A, PERCENT_ADT_TRUCK_109 and
    DETOUR_KILOS_019 (the inspector's official bypass length).
  - OSRM (router.project-osrm.org, OpenStreetMap roads, no key): the actual alternate route. For each bridge we
    route across it between points on a 350 m ring, then take the best OSRM alternative that does not use it.
    Requests are throttled to 1/s and cached in the output file, so a rerun only asks for bridges it lacks.
  - US + Massachusetts holidays from the `holidays` package (Patriots' Day included).

Model (assumptions, all stated in the README)
  - One lane closed. On a bridge with 1-2 lanes that means alternating one-way or a full detour, so all traffic is
    treated as diverted; with 3+ lanes, 1/lanes of it is.
  - Lanes are closed only during the work window, so only that window's traffic detours. Delay of one closure day
    = ADT x window share x day factor x diverted share x extra detour km / 40 km/h (vehicle-hours). Window shares
    from a typical urban hourly profile: off-peak 9 am - 3 pm carries ~32% of daily traffic, night 8 pm - 5 am ~12%.
  - Day factors (FHWA-style day-of-week profile): Mon .95, Tue .98, Wed 1.0, Thu 1.03, Fri 1.08; the working day
    before a holiday is a travel day (x1.15) and, like the holiday itself, under a lane-closure moratorium
    (modelled on MassDOT's holiday lane-closure restrictions).
  - Work window: closures on bridges over 10,000 vehicles per lane per day are night work (8 pm - 5 am), others
    off-peak days (9 am - 3 pm).
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import time
import urllib.request
from pathlib import Path

OSRM = "https://router.project-osrm.org/route/v1/driving/"
DOW = [0.95, 0.98, 1.00, 1.03, 1.08]
SPEED_KMH = 40
NIGHT_PER_LANE = 10_000
WINDOW_SHARE = {"night 8pm-5am": 0.12, "off-peak 9am-3pm": 0.32}


def closure_delay(adt, lanes, extra_km):
    """(vehicle-hours per closure day at day factor 1.0, work window, diverted share)."""
    window = "night 8pm-5am" if adt / max(lanes, 1) > NIGHT_PER_LANE else "off-peak 9am-3pm"
    share = 1.0 if lanes <= 2 else 1 / lanes
    return round(adt * WINDOW_SHARE[window] * share * max(extra_km, 0.2) / SPEED_KMH), window, round(share, 2)


def dms(v: str, neg=False) -> float:
    v = v.strip().zfill(9 if neg else 8)
    d, m, s = (int(v[:3]), int(v[3:5]), int(v[5:]) / 100) if neg else (int(v[:2]), int(v[2:4]), int(v[4:]) / 100)
    x = d + m / 60 + s / 3600
    return -x if neg else x


def offset(lat, lon, bearing_deg, meters):
    b = math.radians(bearing_deg)
    return (lat + meters * math.cos(b) / 111_320, lon + meters * math.sin(b) / (111_320 * math.cos(math.radians(lat))))


def dist_m(a, b):
    """Equirectangular distance in metres between (lat, lon) points; fine at these scales."""
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    y = math.radians(b[0] - a[0])
    return 6_371_000 * math.hypot(x, y)


def point_to_path_m(p, path):
    best = 1e18
    for a, b in zip(path, path[1:]):
        # project p on segment ab in a local metric frame
        ax, ay = 0.0, 0.0
        bx = math.radians(b[1] - a[1]) * math.cos(math.radians(a[0])) * 6_371_000
        by = math.radians(b[0] - a[0]) * 6_371_000
        px = math.radians(p[1] - a[1]) * math.cos(math.radians(a[0])) * 6_371_000
        py = math.radians(p[0] - a[0]) * 6_371_000
        L = bx * bx + by * by
        t = 0 if L == 0 else max(0, min(1, (px * bx + py * by) / L))
        best = min(best, math.hypot(px - (ax + t * bx), py - (ay + t * by)))
    return best


_last = [0.0]


def osrm(*pts, alternatives=True):
    wait = 1.05 - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()
    coords = ";".join(f"{p[1]:.6f},{p[0]:.6f}" for p in pts)
    alt = "&alternatives=3" if alternatives and len(pts) == 2 else ""
    url = f"{OSRM}{coords}?overview=full&geometries=geojson{alt}"
    req = urllib.request.Request(url, headers={"User-Agent": "bridgeops-hackathon/0.1"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.load(r)
    return [{"km": rt["distance"] / 1000, "min": rt["duration"] / 60,
             "path": [[c[1], c[0]] for c in rt["geometry"]["coordinates"]]} for rt in data.get("routes", [])]


def find_detour(lat, lon):
    """1. Route across the bridge between opposite points on a 350 m ring (the trip a closure interrupts).
    2. The alternate route: OSRM's own alternatives first; if none avoids the bridge, force one through a waypoint
       set off to either side of the bridge at growing distances, and keep the shortest that avoids it."""
    p = (lat, lon)
    try:
        for bearing in (0, 90, 45, 135):
            a, b = offset(lat, lon, bearing, 350), offset(lat, lon, bearing + 180, 350)
            routes = osrm(a, b)
            if routes and point_to_path_m(p, routes[0]["path"]) <= 40:
                break
        else:
            return {}  # no short trip crosses this bridge on OSM (coordinates off, or not a road bridge)
        direct = routes[0]
        res = {"direct_km": round(direct["km"], 2), "direct_min": round(direct["min"], 1),
               "direct_path": direct["path"], "ends": [list(a), list(b)]}
        cands = [r for r in routes[1:] if point_to_path_m(p, r["path"]) > 60]
        for side_m in (600, 2000):
            if cands:
                break
            for side in (90, -90):
                w = offset(lat, lon, bearing + side, side_m)
                cands += [r for r in osrm(a, w, b) if point_to_path_m(p, r["path"]) > 60]
        if cands:
            alt = min(cands, key=lambda r: r["min"])
            res.update(detour_km=round(alt["km"], 2), detour_min=round(alt["min"], 1), detour_path=alt["path"],
                       extra_km=round(alt["km"] - direct["km"], 2), extra_min=round(alt["min"] - direct["min"], 1))
        return res
    except Exception as e:  # network trouble: fall back to NBI's detour length
        return {"error": str(e)[:120]}


def calendar(week_start: str):
    import holidays
    start = dt.date.fromisoformat(week_start)
    days = [start + dt.timedelta(d) for d in range(5)]
    hol = holidays.US(subdiv="MA", years={d.year for d in days} | {(start + dt.timedelta(7)).year})
    out = []
    for i, d in enumerate(days):
        name = hol.get(d)
        nxt = d + dt.timedelta(1)
        while nxt.weekday() >= 5:
            nxt += dt.timedelta(1)
        travel = hol.get(nxt) if not name else None
        factor = DOW[i] * (1.15 if travel else 1.0)
        out.append({"date": d.isoformat(), "weekday": d.strftime("%a"), "holiday": name,
                    "travel_day_before": travel, "moratorium": bool(name or travel),
                    "factor": round(factor, 3)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data")
    ap.add_argument("--zones", required=True, help="board json: which bridges to route")
    ap.add_argument("--out", default="traffic.json")
    ap.add_argument("--no-route", action="store_true", help="offline: skip OSRM, use NBI detour lengths only")
    a = ap.parse_args()
    board = json.loads(Path(a.zones).read_text())
    zones = sorted({t["allowed_zones"][0] for t in board["tasks"]})
    nbi = {}
    for r in csv.DictReader(open(Path(a.data) / "DERIVED_bridges.csv")):
        s = r["STRUCTURE_NUMBER_008"]
        nbi[f"{s[0]}-{s[1:3]}-{s[3:6]}"] = r
    cache = json.loads(Path(a.out).read_text()).get("bridges", {}) if Path(a.out).exists() else {}
    out = {}
    for i, z in enumerate(zones, 1):
        r = nbi.get(z)
        if r is None:
            continue
        lat, lon = dms(r["LAT_016"]), dms(r["LONG_017"], neg=True)
        adt, lanes = int(r["ADT_029"] or 0), max(1, int(r["TRAFFIC_LANES_ON_028A"] or 1))
        b = {"lat": round(lat, 6), "lon": round(lon, 6), "adt": adt, "lanes": lanes,
             "truck_pct": int(r["PERCENT_ADT_TRUCK_109"] or 0), "nbi_detour_km": float(r["DETOUR_KILOS_019"] or 0),
             "carries": " ".join(r["FACILITY_CARRIED_007"].split()), "over": " ".join(r["FEATURES_DESC_006A"].split()),
             "district": "D6" if r["CLUSTER"] == "Greater Boston" else "D1"}
        route = cache.get(z, {}).get("route")
        if a.no_route:
            route = route or {}
        elif route is None or "error" in route:
            route = find_detour(lat, lon)
            print(f"[{i}/{len(zones)}] {z} {b['carries'][:24]:24} ->",
                  f"detour +{route['extra_km']} km" if "extra_km" in route else "no OSRM alternative", flush=True)
        b["route"] = route
        cache[z] = {"route": route}
        if i % 10 == 0:  # save progress: a rerun only routes bridges it lacks
            Path(a.out).write_text(json.dumps({"week_start": board["week_start"], "bridges": cache}))
        # extra km: OSRM's when it found an alternate route, else NBI item 19 (199 = no detour possible, cap it)
        extra = route.get("extra_km")
        b["extra_km"], b["extra_src"] = (extra, "osrm") if extra is not None else (min(b["nbi_detour_km"], 50), "nbi")
        b["delay_vh"], b["work_window"], b["diverted_share"] = closure_delay(adt, lanes, b["extra_km"])
        out[z] = b
    # which other bridges sit on each bridge's detour: closing both the same day sends traffic onto a closure
    for z, b in out.items():
        path = b["route"].get("detour_path")
        b["on_detour"] = sorted(o for o, ob in out.items() if o != z and path and
                                point_to_path_m((ob["lat"], ob["lon"]), path) < 50)
    Path(a.out).write_text(json.dumps({"week_start": board["week_start"], "bridges": out}, indent=1))
    found = sum(1 for b in out.values() if b["extra_src"] == "osrm")
    print(f"{len(out)} bridges: {found} with an OSRM detour, {len(out) - found} on NBI detour length; "
          f"{sum(1 for b in out.values() if b['on_detour'])} have another board bridge on their detour")


if __name__ == "__main__":
    main()
