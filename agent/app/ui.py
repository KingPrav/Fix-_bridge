"""Shared look for the review app: site-office colors, hazard stripe, severity chips and cards.

Color meaning is the same everywhere:
  red = critical / unavailable, orange = high / action, yellow = watch / partly busy,
  green = OK / available, blue = done by a person (signed, assigned), grey = not applicable.
"""
from __future__ import annotations

import html

import streamlit as st

RED, ORANGE, YELLOW, GREEN, BLUE, GREY = "#E5484D", "#FF8C1A", "#F2B705", "#3DA35D", "#4C9AFF", "#6B7280"
SEVERITY = {"critical": RED, "high": ORANGE, "medium": YELLOW, "ok": GREEN}
STATUS = {"draft": YELLOW, "approved": BLUE, "signed": BLUE, "rejected": GREY}

CSS = f"""
<style>
@import url('https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@500;600&display=swap');
html, body, [class*="st-"], .stMarkdown, .stText {{ font-family: 'Barlow', 'Helvetica Neue', Arial, sans-serif; }}
[data-testid="stIconMaterial"], [class*="material-symbols"], [data-testid="stExpanderIcon"] {{
  font-family: 'Material Symbols Rounded' !important; }}
h1, h2, h3, [data-testid="stMetricValue"] {{ font-family: 'Barlow Condensed', 'Arial Narrow', sans-serif !important;
  letter-spacing: .02em; }}
h1, h2 {{ text-transform: uppercase; }}
.hazard {{ height: 8px; margin: -1rem 0 1rem 0; border-radius: 2px;
  background: repeating-linear-gradient(-45deg, {YELLOW} 0 14px, #15181C 14px 28px); }}
section[data-testid="stSidebar"] {{ border-right: 3px solid {ORANGE}; }}
[data-testid="stMetric"] {{ background: #22272E; border-left: 4px solid {ORANGE}; padding: .6rem .9rem; border-radius: 4px; }}
.kpi {{ background: #22272E; border-radius: 4px; padding: .7rem 1rem; border-left: 6px solid var(--c); }}
.kpi .v {{ font-family: 'Barlow Condensed', sans-serif; font-size: 2.1rem; font-weight: 600; color: var(--c); line-height: 1.1; }}
.kpi .l {{ font-size: .85rem; color: #A9ADB4; text-transform: uppercase; letter-spacing: .05em; }}
.chip {{ display: inline-block; padding: 1px 8px; border-radius: 3px; font-size: .75rem; font-weight: 600;
  letter-spacing: .05em; text-transform: uppercase; color: #15181C; background: var(--c); margin-right: 6px; }}
.card {{ background: #1D2127; border-left: 5px solid var(--c); border-radius: 4px; padding: .55rem .8rem; margin-bottom: .45rem; }}
.card .meta {{ color: #A9ADB4; font-size: .8rem; margin-top: 2px; }}
.legend span {{ display: inline-flex; align-items: center; margin-right: 16px; font-size: .85rem; color: #C9CCD1; }}
.legend i {{ width: 14px; height: 14px; border-radius: 2px; margin-right: 6px; background: var(--c); display: inline-block; }}
</style>
"""


def setup():
    st.markdown(CSS, unsafe_allow_html=True)


def hazard():
    st.markdown('<div class="hazard"></div>', unsafe_allow_html=True)


def kpis(items):
    """items: list of (label, value, color)."""
    per_row = len(items) if len(items) <= 4 else 3
    for i in range(0, len(items), per_row):
        row = items[i:i + per_row]
        cols = st.columns(per_row)
        for col, (label, value, color) in zip(cols, row):
            _kpi(col, label, value, color)


def _kpi(col, label, value, color):
    col.markdown(f'<div class="kpi" style="--c:{color}; margin-bottom:.6rem"><div class="v">{html.escape(str(value))}</div>'
                 f'<div class="l">{html.escape(label)}</div></div>', unsafe_allow_html=True)


def chip(text, color):
    return f'<span class="chip" style="--c:{color}">{html.escape(str(text))}</span>'


def card(body_html, color, meta=None):
    m = f'<div class="meta">{meta}</div>' if meta else ""
    st.markdown(f'<div class="card" style="--c:{color}">{body_html}{m}</div>', unsafe_allow_html=True)


def legend(items):
    st.markdown('<div class="legend">' + "".join(
        f'<span><i style="--c:{c}"></i>{html.escape(t)}</span>' for t, c in items) + "</div>", unsafe_allow_html=True)


def cell(color):
    """Styler css for a colored table cell."""
    return f"background-color: {color}; color: #15181C; font-weight: 600"
