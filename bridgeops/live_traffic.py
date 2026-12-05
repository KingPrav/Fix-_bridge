"""Live traffic from TomTom -> live_traffic.json (local only: it is gitignored, and so is the key).

  TOMTOM_API_KEY in the environment or in .env next to this file
  python live_traffic.py --board board_week_2026-12-07_traffic.json [--out live_traffic.json]

What it fetches
  - Flow at each board bridge (Traffic Flow Segment Data): current vs free-flow speed, and whether TomTom reports the
    road closed right now.
  - Incidents around each district's bridges (Traffic Incident Details): jams, road closures, roadworks, with their
    road geometry and start / end times.

What BridgeOps does with it
  - Road closures and roadworks still active during the planning week become incidents the Highway Operations
    Center reports to the referee at the start of the week (scenario_live.yaml): closures whose detour runs through
    them cannot use those days.
  - The map shows live speeds at each bridge and every incident's road.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
CATEGORY = {0: "unknown", 1: "accident", 2: "fog", 3: "dangerous conditions", 4: "rain", 5: "ice", 6: "jam",
            7: "lane closed", 8: "road closed", 9: "roadworks", 10: "wind", 11: "flooding", 14: "broken-down vehicle"}
BLOCKING = {1, 7, 8, 9, 11}
FIELDS = ("{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,"
          "events{description,code},startTime,endTime,from,to,length,delay,roadNumbers}}}")


def key():
    k = os.environ.get("TOMTOM_API_KEY")
    if not k and (HERE / ".env").exists():
        for line in (HERE / ".env").read_text().splitlines():
            if line.startswith("TOMTOM_API_KEY="):
                k = line.split("=", 1)[1].strip()
    if not k:
        raise SystemExit("set TOMTOM_API_KEY (environment or .env)")
    return k


def get(url, params):
    time.sleep(0.25)  # stay well under TomTom's queries-per-second limit
    with urllib.request.urlopen(f"{url}?{urllib.parse.urlencode(params)}", timeout=20) as r:
        return json.load(r)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--board", required=True)
    ap.add_argument("--out", default="live_traffic.json")
    a = ap.parse_args()
    board = json.loads(Path(a.board).read_text())
    k = key()
    bridges = board["traffic"]["bridges"]
    week = [dt.datetime.fromisoformat(d["date"]).replace(tzinfo=dt.timezone.utc) for d in board["traffic"]["days"]]

    flow = {}
    for z, b in bridges.items():
        try:
            f = get("https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/12/json",
                    {"point": f"{b['lat']},{b['lon']}", "unit": "KMPH", "key": k})["flowSegmentData"]
            flow[z] = {"current_kmh": f["currentSpeed"], "free_kmh": f["freeFlowSpeed"],
                       "ratio": round(f["currentSpeed"] / max(f["freeFlowSpeed"], 1), 2),
                       "closed_now": f.get("roadClosure", False), "confidence": f.get("confidence")}
        except Exception as e:
            flow[z] = {"error": str(e)[:80]}

    incidents, seen = [], set()
    for dist in ("D6", "D1"):
        pts = [(b["lat"], b["lon"]) for b in bridges.values() if b["district"] == dist]
        if not pts:
            continue
        # one box per ~0.4 degree tile around the district's bridges (TomTom caps the box area)
        tiles = {(round(la / 0.4) * 0.4, round(lo / 0.4) * 0.4) for la, lo in pts}
        for la, lo in sorted(tiles):
            bbox = f"{lo - 0.25:.3f},{la - 0.25:.3f},{lo + 0.25:.3f},{la + 0.25:.3f}"
            try:
                data = get("https://api.tomtom.com/traffic/services/5/incidentDetails",
                           {"bbox": bbox, "fields": FIELDS, "language": "en-US",
                            "timeValidityFilter": "present,future", "key": k})
            except Exception as e:
                print("incidents", bbox, "failed:", str(e)[:80])
                continue
            for x in data.get("incidents", []):
                p = x["properties"]
                if p["id"] in seen:
                    continue
                seen.add(p["id"])
                g = x["geometry"]
                coords = g["coordinates"] if g["type"] == "LineString" else [g["coordinates"]]
                end = p.get("endTime")
                end_dt = dt.datetime.fromisoformat(end.replace("Z", "+00:00")) if end else None
                active = [i for i, d in enumerate(week) if end_dt is None or end_dt >= d]
                incidents.append({
                    "id": p["id"], "district": dist, "category": CATEGORY.get(p["iconCategory"], "other"),
                    "blocking": p["iconCategory"] in BLOCKING, "description": (p.get("events") or [{}])[0].get(
                        "description", ""), "from": p.get("from"), "to": p.get("to"), "start": p.get("startTime"),
                    "end": end, "delay_s": p.get("delay"), "length_m": p.get("length"),
                    "path": [[round(c[1], 6), round(c[0], 6)] for c in coords], "active_week_days": active})
    planning = [i for i in incidents if i["blocking"] and i["active_week_days"]]
    Path(a.out).write_text(json.dumps({"fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                                       "source": "TomTom Traffic Flow + Incident Details", "flow": flow,
                                       "incidents": incidents, "for_planning_week": [i["id"] for i in planning]},
                                      indent=1))
    slow = sorted((v["ratio"], z) for z, v in flow.items() if "ratio" in v)[:5]
    print(f"flow at {sum('ratio' in v for v in flow.values())}/{len(flow)} bridges; slowest now: {slow}")
    cats = {}
    for i in incidents:
        cats[i["category"]] = cats.get(i["category"], 0) + 1
    print(f"{len(incidents)} incidents {cats}; {len(planning)} closures/roadworks still active in the week of "
          f"{board['week_start']}")
    print("wrote", a.out)


if __name__ == "__main__":
    main()
