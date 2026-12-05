"""Code mappings, kept as data so they can be reviewed and changed in one place."""

# Report severity -> MassDOT BIH 4.6.4 deficiency category.
# The simulated reports add "Moderate", which the handbook does not define; we treat it as S (Severe/Major).
SEVERITY_TO_CODE = {"Minor": "M", "Moderate": "S", "Severe": "S", "Critical": "C-S"}

# Report urgency -> BIH 4.6.4 urgency code. "Schedule" is not a handbook code; treated as P (Prioritize).
URGENCY_TO_CODE = {"Immediate": "I", "ASAP": "A", "Prioritize": "P", "Schedule": "P"}

# A Critical finding becomes C-H (hazard to the public) instead of C-S when it is about these.
HAZARD_ELEMENTS = {"Railing", "Signs"}
HAZARD_WORDS = ("loose concrete", "falling", "sidewalk", "railing missing", "missing section of bridge railing")

# Element names used in the simulated reports (taken from the REMARKS sections). Longest match wins.
ELEMENTS = [
    "Wearing surface", "Beams/girders", "Culvert barrel", "Load rating",
    "Abutments", "Bearings", "Channel", "Deck", "Diaphragms", "Joints",
    "Piers", "Railing", "Scour", "Signs", "Wingwalls",
]

COMPONENTS = ("DECK", "SUPER", "SUB", "CHANNEL", "CULVERT")

RATING_ITEMS = {
    "58": ("Deck", "DECK_COND_058"),
    "59": ("Superstructure", "SUPERSTRUCTURE_COND_059"),
    "60": ("Substructure", "SUBSTRUCTURE_COND_060"),
    "61": ("Channel", "CHANNEL_COND_061"),
    "62": ("Culvert", "CULVERT_COND_062"),
}

# NBI Item 22 owner codes that mean a city, town or county owns the bridge.
MUNICIPAL_OWNERS = {"02", "03", "04"}


def deficiency_code(severity_raw, element, description):
    code = SEVERITY_TO_CODE.get(severity_raw)
    if code == "C-S":
        text = (description or "").lower()
        if element in HAZARD_ELEMENTS or any(w in text for w in HAZARD_WORDS):
            code = "C-H"
    return code


FEATURE_PREFIXES = ("WATER ", "HWY ", "RR ", "COMB ", "TR ", "BIKE ", "PED ")


def bridge_name(b) -> str:
    """Readable 'road over feature' from NBI items 7 and 6A (drops coding prefixes like WATER/HWY)."""
    def clean(t):
        t = " ".join((t or "").split())
        for p in FEATURE_PREFIXES:
            if t.startswith(p):
                t = t[len(p):]
        return t.title()
    return f"{clean(b['FACILITY_CARRIED_007'])} over {clean(b['FEATURES_DESC_006A'])}"
