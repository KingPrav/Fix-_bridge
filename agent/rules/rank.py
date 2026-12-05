"""B2: risk ranking for all 200 bridges, with the reason behind every point.

Score = condition + open flags + exposure (traffic x detour, trucks) + status + scour/flood + trend.
Weights are plain numbers below so an engineer can see and change them.
"""
from __future__ import annotations

import json
import math
import sys

from agent.common import db
from agent.rules.checks import floods_near

W = dict(
    condition_per_point=6,     # per point below 9 of the lowest current rating
    critical_flag=12, high_flag=4, medium_flag=2, flag_cap=60,
    traffic_log=4,             # per order of magnitude of ADT x detour km
    trucks_per_10pct=2,
    posted=8, shored_or_temp=10, closed=4,
    scour_critical=15, scour_monitor=6,
    flood_recent=8,
    trend_per_point=3,         # per point the lowest rating fell since 2015
)


def lowest(vals):
    nums = [db.rating_int(v) for v in vals]
    nums = [n for n in nums if n is not None]
    return min(nums) if nums else None


def run(verbose=True):
    con = db.agent()
    rows = []
    for b in con.execute("SELECT * FROM src.derived_bridges"):
        key = b["STRUCTURE_NUMBER_008"][:9]
        reasons = []

        def add(points, why):
            if points:
                reasons.append({"points": round(points, 1), "why": why})

        rep = con.execute("SELECT * FROM reports WHERE bridge_key=? AND is_prior=0 AND extract_method='regex' "
                          "ORDER BY insp_date DESC LIMIT 1", (key,)).fetchone()
        inv_low = lowest([b["DECK_COND_058"], b["SUPERSTRUCTURE_COND_059"], b["SUBSTRUCTURE_COND_060"],
                          b["CHANNEL_COND_061"], b["CULVERT_COND_062"]])
        rep_low = lowest([r["rating"] for r in con.execute(
            "SELECT rating FROM findings WHERE report_id=? AND kind='rating'", (rep["report_id"],))]) if rep else None
        low = rep_low if rep_low is not None else inv_low
        if low is not None:
            src = f"latest report {rep['insp_date']}" if rep_low is not None else "inventory"
            add((9 - low) * W["condition_per_point"], f"Lowest condition rating {low} ({src})")

        fc = dict(con.execute("SELECT severity, COUNT(*) FROM flags WHERE bridge_key=? AND status='open' GROUP BY 1", (key,)).fetchall())
        fpts = min(W["flag_cap"], fc.get("critical", 0) * W["critical_flag"] + fc.get("high", 0) * W["high_flag"] + fc.get("medium", 0) * W["medium_flag"])
        if fpts:
            add(fpts, f"Open flags: {fc.get('critical', 0)} critical, {fc.get('high', 0)} high, {fc.get('medium', 0)} medium")

        adt, det = int(b["ADT_029"] or 0), float(b["DETOUR_KILOS_019"] or 0)
        add(W["traffic_log"] * math.log10(1 + adt * max(det, 1)), f"{adt:,} vehicles/day, {det:g} km detour if closed")
        trucks = int(b["PERCENT_ADT_TRUCK_109"] or 0)
        add(W["trucks_per_10pct"] * trucks / 10, f"{trucks}% trucks")

        st = b["OPEN_CLOSED_POSTED_041"]
        if st in ("P", "R"):
            add(W["posted"], "Posted for load or other restriction (Item 41)")
        elif st in ("D", "E"):
            add(W["shored_or_temp"], "Open with temporary shoring or temporary structure (Item 41)")
        elif st == "K":
            add(W["closed"], "Closed to traffic (Item 41)")

        sc = b["SCOUR_CRITICAL_113"]
        if sc and sc.isdigit():
            if int(sc) <= 3:
                add(W["scour_critical"], f"Scour critical (Item 113 = {sc})")
            elif int(sc) <= 5:
                add(W["scour_monitor"], f"Scour: stable but monitor (Item 113 = {sc})")
            floods = floods_near(con, b, since=f"{db.TODAY.year - 1}-01-01")
            if floods:
                f = floods[-1]
                add(W["flood_recent"], f"NOAA {f['type'].lower()} {f['date']} near {f['place']} ({f['km']} km)")

        hist = [lowest([h["DECK_COND_058"], h["SUPERSTRUCTURE_COND_059"], h["SUBSTRUCTURE_COND_060"],
                        h["CHANNEL_COND_061"], h["CULVERT_COND_062"]])
                for h in con.execute("SELECT * FROM src.derived_rating_history WHERE CURRENT_STRUCTURE_NUMBER_008=? "
                                     "AND NBI_YEAR>=2015 ORDER BY NBI_YEAR", (b["STRUCTURE_NUMBER_008"],))]
        hist = [h for h in hist if h is not None]
        if hist and low is not None and max(hist) > low:
            add(W["trend_per_point"] * (max(hist) - low), f"Lowest rating fell from {max(hist)} (since 2015) to {low}")

        score = round(sum(r["points"] for r in reasons), 1)
        rows.append((key, score, sorted(reasons, key=lambda r: -r["points"])))

    rows.sort(key=lambda r: -r[1])
    con.execute("DELETE FROM priorities")
    for rank, (key, score, reasons) in enumerate(rows, 1):
        con.execute("INSERT INTO priorities VALUES (?,?,?,?,?)", (key, score, rank, json.dumps(reasons), db.now()))
    db.audit(con, "agent", "system", "rank_bridges", "priorities", detail={"bridges": len(rows), "weights": W})
    con.commit()
    if verbose:
        print("Top 10 by risk:")
        for key, score, reasons in rows[:10]:
            town = con.execute("SELECT TOWN FROM src.derived_bridges WHERE substr(STRUCTURE_NUMBER_008,1,9)=?", (key,)).fetchone()[0]
            print(f"  {score:6.1f}  {key}  {town:<14} {reasons[0]['why']}")
    return con


if __name__ == "__main__":
    run(verbose="-q" not in sys.argv)
