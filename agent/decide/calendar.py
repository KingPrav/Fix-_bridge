"""Season, holiday and weather facts the decision engine uses. All dates are public calendars; storm counts are NOAA.

Holiday windows follow common MassDOT practice of no lane closures on busy routes around major holidays
(confirm against the district's current holiday moratorium memo).
"""
from __future__ import annotations

from datetime import date, timedelta
from functools import lru_cache

from agent.common import db

# (start, end, name, applies_to) ; applies_to: "busy" = busy/urban routes only, "all" = every work zone
HOLIDAYS = [
    (date(2026, 11, 25), date(2026, 11, 30), "Thanksgiving travel", "busy"),
    (date(2026, 12, 1), date(2027, 1, 2), "Holiday shopping and travel season", "busy"),
    (date(2026, 12, 24), date(2026, 12, 26), "Christmas", "all"),
    (date(2026, 12, 31), date(2027, 1, 1), "New Year (First Night in Boston)", "all"),
    (date(2027, 2, 13), date(2027, 2, 21), "February school vacation week", "busy"),
    (date(2027, 4, 17), date(2027, 4, 19), "Patriots' Day / Boston Marathon", "boston"),
    (date(2027, 5, 28), date(2027, 5, 31), "Memorial Day weekend", "busy"),
    (date(2027, 7, 2), date(2027, 7, 5), "Independence Day", "all"),
    (date(2027, 8, 30), date(2027, 9, 6), "College move-in and Labor Day", "busy"),
]

WINTER = "Dec 1 - Mar 31"
# State holidays: no crew work these days.
NO_WORK = {date(2026, 11, 26), date(2026, 11, 27), date(2026, 12, 24), date(2026, 12, 25), date(2027, 1, 1),
           date(2027, 1, 18), date(2027, 2, 15), date(2027, 4, 19), date(2027, 5, 31), date(2027, 6, 18),
           date(2027, 7, 5), date(2027, 9, 6), date(2027, 10, 11), date(2027, 11, 11), date(2027, 11, 25)}


def workday(d: date) -> bool:
    return d.weekday() < 5 and d not in NO_WORK


COUNTY = {"001": "BARNSTABLE", "003": "BERKSHIRE", "005": "BRISTOL", "007": "DUKES", "009": "ESSEX", "011": "FRANKLIN",
          "013": "HAMPDEN", "015": "HAMPSHIRE", "017": "MIDDLESEX", "019": "NANTUCKET", "021": "NORFOLK",
          "023": "PLYMOUTH", "025": "SUFFOLK", "027": "WORCESTER"}


def in_winter(d: date) -> bool:
    return d.month in (12, 1, 2, 3)


def spring_start(d: date) -> date:
    """First workday after the winter restriction."""
    if not in_winter(d):
        return d
    y = d.year + (1 if d.month == 12 else 0)
    return date(y, 4, 1)


def blackouts(d0: date, d1: date, busy: bool, boston: bool):
    """Holiday windows that overlap [d0, d1] and apply to this bridge."""
    out = []
    for s, e, name, scope in HOLIDAYS:
        applies = scope == "all" or (scope == "busy" and busy) or (scope == "boston" and boston)
        if applies and s <= d1 and e >= d0:
            out.append((s, e, name))
    return out


def next_clear_start(d: date, days: int, busy: bool, boston: bool, limit: int = 400) -> tuple[date, list]:
    """Earliest start on/after d such that [start, start+days) avoids applicable holiday windows."""
    skipped = []
    for _ in range(limit):
        end = d + timedelta(days=max(days, 1) - 1)
        hit = blackouts(d, end, busy, boston)
        if not hit:
            return d, skipped
        skipped += [h for h in hit if h not in skipped]
        d = max(h[1] for h in hit) + timedelta(days=1)
    return d, skipped


@lru_cache(maxsize=None)
def winter_storms_per_season(county_code: str) -> float:
    """Average NOAA winter storm / heavy snow / winter weather events per winter in the bridge's county zones."""
    name = COUNTY.get((county_code or "").zfill(3))
    if not name:
        return 0.0
    con = db.source()
    rows = con.execute(
        "SELECT YEAR, COUNT(*) FROM public_storm_events WHERE EVENT_TYPE IN ('Winter Storm','Heavy Snow','Winter Weather',"
        "'Blizzard','Ice Storm') AND upper(CZ_NAME) LIKE ? GROUP BY YEAR", (f"%{name}%",)).fetchall()
    years = con.execute("SELECT COUNT(DISTINCT YEAR) FROM public_storm_events").fetchone()[0] or 1
    return round(sum(r[1] for r in rows) / years, 1)
