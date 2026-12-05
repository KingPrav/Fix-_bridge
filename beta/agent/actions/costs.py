"""Cost estimates for repair work orders, priced from real MassDOT bid tabulations (derived_unit_costs).

Inspection reports measure damage (SF of spall, LF of scour, EA of connections); bid items are priced in
construction units (CY of concrete, TON of riprap, LB of steel). Converting needs assumptions. Every assumption
is named, has a default, is shown with the estimate, and can be changed by the engineer in the app.

Range = quantity x (lowest .. highest low-bid unit price seen across contracts); median in between.
Excludes mobilization, traffic control, design and contingency. An estimate is a planning number, not a bid.
"""
from __future__ import annotations

import statistics
from functools import lru_cache

from agent.common import db

# name -> (default, unit, plain description)
ASSUMPTIONS = {
    "patch_depth_in": (3.0, "in", "Concrete patch depth for spalls and delamination"),
    "band_width_ft": (1.0, "ft", "Width of concrete repair band when damage is measured in LF"),
    "hma_depth_in": (2.0, "in", "Asphalt patch depth for wearing surface"),
    "riprap_width_ft": (10.0, "ft", "Riprap apron width along scoured length"),
    "riprap_thick_ft": (2.0, "ft", "Riprap layer thickness"),
    "steel_lb_per_lf": (40.0, "lb/LF", "Repair steel per LF of beam/girder section loss"),
    "steel_lb_per_ea": (150.0, "lb/EA", "Repair steel per repair location counted in EA"),
    "invert_width_ft": (4.0, "ft", "Culvert invert paving width"),
    "invert_thick_in": (6.0, "in", "Culvert invert paving thickness"),
}
RIPRAP_TON_PER_CY = 1.6
HMA_TON_PER_SY_IN = 0.055
EXCLUDES = "Excludes mobilization, traffic control, design and contingency."


def defaults():
    return {k: v[0] for k, v in ASSUMPTIONS.items()}


# element -> list of components. Each component: (bid item keywords, first match wins), and a converter
# from the finding's (qty, unit) to the bid unit. Converter returns (quantity, [assumption names used]) or None.
def _sf_to_cy(q, u, a):
    if u == "SF":
        return q * a["patch_depth_in"] / 12 / 27, ["patch_depth_in"]
    if u == "LF":
        return q * a["band_width_ft"] * a["patch_depth_in"] / 12 / 27, ["band_width_ft", "patch_depth_in"]
    return None


def _hma(q, u, a):
    if u == "SF":
        return q / 9 * a["hma_depth_in"] * HMA_TON_PER_SY_IN, ["hma_depth_in"]
    return None


def _riprap(q, u, a):
    if u == "LF":
        return q * a["riprap_width_ft"] * a["riprap_thick_ft"] / 27 * RIPRAP_TON_PER_CY, ["riprap_width_ft", "riprap_thick_ft"]
    return None


def _steel(q, u, a):
    if u == "LF":
        return q * a["steel_lb_per_lf"], ["steel_lb_per_lf"]
    if u == "EA":
        return q * a["steel_lb_per_ea"], ["steel_lb_per_ea"]
    return None


def _invert(q, u, a):
    if u == "LF":
        return q * a["invert_width_ft"] * a["invert_thick_in"] / 12 / 27, ["invert_width_ft", "invert_thick_in"]
    return None


def _same(target):
    def f(q, u, a):
        ok = {("LF", "FT"), ("EA", "EA"), ("SF", "SF"), ("SY", "SY")}
        return (q, []) if (u, target) in ok else None
    return f


def _one(q, u, a):
    return 1, []


RECIPES = {
    "Deck": [(["RAPID HARDENING CEMENTITIOUS PRODUCTS"], _sf_to_cy)],
    "Abutments": [(["RAPID HARDENING CEMENTITIOUS PRODUCTS"], _sf_to_cy)],
    "Piers": [(["RAPID HARDENING CEMENTITIOUS PRODUCTS"], _sf_to_cy)],
    "Wingwalls": [(["RAPID HARDENING CEMENTITIOUS PRODUCTS"], _sf_to_cy)],
    "Wearing surface": [(["HMA FOR PATCHING"], _hma)],
    "Scour": [(["BRIDGE RIPRAP", "DUMPED RIPRAP"], _riprap)],
    "Channel": [(["BRIDGE RIPRAP", "DUMPED RIPRAP"], _riprap)],
    "Beams/girders": [(["STRUCTURAL STEEL REPAIRS", "MISCELLANEOUS STEEL REPAIRS"], _steel)],
    "Diaphragms": [(["STRUCTURAL STEEL REPAIRS", "MISCELLANEOUS STEEL REPAIRS"], _steel)],
    "Bearings": [(["JACKING AND SHORING"], _same("EA")),
                 (["ANCHOR BOLT CORRECTIVE ACTION AT BEARINGS"], _same("EA"))],
    "Joints": [(["SAWING AND SEALING JOINTS IN ASPHALT PAVEMENT AT BRIDGE"], _same("FT"))],
    "Railing": [(["GUARDRAIL, TL-3 (SINGLE FACED)", "GUARDRAIL, TL-2 (SINGLE FACED)"], _same("FT"))],
    "Culvert barrel": [(["3000 PSI CEMENT CONCRETE"], _invert)],
    "Load rating": [(["TRAFFIC SIGN REMOVED AND RESET"], _same("EA"))],
}
# Critical structural work adds temporary shoring (one setup).
SHORING = (["TEMPORARY SHORING"], _one)
SHORING_FOR = {"Beams/girders", "Diaphragms", "Bearings", "Piers", "Abutments", "Culvert barrel"}


@lru_cache(maxsize=None)
def _bid(keyword: str):
    rows = db.source().execute(
        "SELECT item_no, item_description, unit, low_bid_unit, office_estimate_unit, source_pdf FROM derived_unit_costs "
        "WHERE item_description LIKE ?", (keyword + "%",)).fetchall()
    lows = [float(r["low_bid_unit"]) for r in rows if r["low_bid_unit"]]
    if not lows:
        return None
    offs = [float(r["office_estimate_unit"]) for r in rows if r["office_estimate_unit"]]
    return {"item_no": rows[0]["item_no"], "description": rows[0]["item_description"], "unit": rows[0]["unit"],
            "low": min(lows), "median": statistics.median(lows), "high": max(lows),
            "office_estimate": statistics.median(offs) if offs else None, "bids_seen": len(lows),
            "contracts": sorted({r["source_pdf"] for r in rows})}


# Work the bid tabs cannot price per unit, recognized from the finding text.
NOT_UNIT_PRICED = [
    (("paint", "coating"), "Painting is bid per bridge as a lump sum, not per foot; needs an estimator"),
    (("debris", "vegetation", "graffiti"), "Crew maintenance work with no bid item; cost is crew hours"),
]


def estimate(element: str | None, qty: float | None, unit: str | None, critical: bool = False, a: dict | None = None,
             description: str = ""):
    """Returns {low, median, high, lines, assumptions, excludes} or {needs_estimator: reason}."""
    a = {**defaults(), **(a or {})}
    low = (description or "").lower()
    for words, reason in NOT_UNIT_PRICED:
        if any(w in low for w in words):
            return {"needs_estimator": reason}
    recipe = list(RECIPES.get(element or "", []))
    if critical and element in SHORING_FOR:
        recipe.append(SHORING)
    if not recipe:
        return {"needs_estimator": f"No bid item mapped for {element or 'this element'}"}
    if not qty:
        return {"needs_estimator": "No quantity in the report"}
    lines, used = [], []
    for keywords, conv in recipe:
        bid = next((b for b in map(_bid, keywords) if b), None)
        out = conv(qty, unit, a) if bid else None
        if not bid or not out:
            continue
        q, names = out
        used += names
        lines.append({"item_no": bid["item_no"], "item": bid["description"], "quantity": round(q, 2), "unit": bid["unit"],
                      "unit_price_low": bid["low"], "unit_price_median": bid["median"], "unit_price_high": bid["high"],
                      "office_estimate_unit": bid["office_estimate"], "bids_seen": bid["bids_seen"],
                      "contracts": bid["contracts"],
                      "low": round(q * bid["low"]), "median": round(q * bid["median"]), "high": round(q * bid["high"])})
    if not lines:
        return {"needs_estimator": f"No bid item matches {element} measured in {unit}"}
    return {"low": sum(x["low"] for x in lines), "median": sum(x["median"] for x in lines),
            "high": sum(x["high"] for x in lines), "lines": lines,
            "assumptions": {n: {"value": a[n], "unit": ASSUMPTIONS[n][1], "what": ASSUMPTIONS[n][2]}
                            for n in dict.fromkeys(used)},
            "excludes": EXCLUDES}


def money(v) -> str:
    v = float(v or 0)
    return f"${v / 1e6:,.2f}M" if v >= 1e6 else f"${v / 1e3:,.0f}k" if v >= 1e4 else f"${v:,.0f}"
