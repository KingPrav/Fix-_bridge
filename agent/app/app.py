"""D: engineer review and signature app.

Run: streamlit run agent/app/app.py
Writes only drafts.status / drafts.content_json (on edit) and audit_log (insert only).
"""
from __future__ import annotations

import html
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import altair as alt
import pandas as pd
import pypdfium2 as pdfium
import streamlit as st

from agent.common import db
from agent.actions import costs as costlib
from agent.actions import crews as crewlib
from agent.app import ui
from agent.common.codes import RATING_ITEMS

st.set_page_config(page_title="Bridge inspection review", layout="wide")
ui.setup()

ROLES = ["DBIE", "Assistant DBIE", "District Bridge Engineer", "District Highway Director"]
SCOPE = ("I reviewed the agent's findings and the source report per MassDOT BIH 4.10. "
         "This signature does not certify the field inspection itself.")
TYPE_LABEL = {
    "work_order": "Work order", "critical_deficiency_form": "Critical deficiency form",
    "scour_113_reeval_request": "Item 113 scour re-evaluation", "si_a_correction": "Inventory (SI&A) correction",
    "post_flood_inspection": "Post-flood inspection request", "town_letter": "Letter to town",
    "small_bridge_program": "Small Bridge Program eligibility",
}
DRAFT_ICON = {"draft": ":material/pending_actions:", "approved": ":material/task_alt:", "signed": ":material/verified:",
              "rejected": ":material/block:"}


def con():
    return db.agent()


def q(sql, *args):
    c = con()
    return pd.read_sql_query(sql, c, params=args)


@st.cache_data(show_spinner=False)
def page_image(file_path: str, page: int):
    pdf = pdfium.PdfDocument(str(db.ROOT / file_path))
    return pdf[page - 1].render(scale=1.6).to_pil()


def lowest_current_rating(c, key):
    rep = c.execute(f"SELECT report_id FROM reports WHERE bridge_key=? AND is_prior=0 AND {db.CURRENT_SQL} "
                    "ORDER BY insp_date DESC LIMIT 1", (key,)).fetchone()
    vals = [r[0] for r in c.execute("SELECT rating FROM findings WHERE report_id=? AND kind='rating'", (rep[0],))] if rep else []
    nums = [db.rating_int(v) for v in vals if db.rating_int(v) is not None]
    return min(nums) if nums else None


def can_sign(c, draft, role):
    """Returns (allowed, signature_as, reason). Routing follows MassDOT BIH 4.10."""
    req = draft["required_role"]
    if role == req:
        return True, role, None
    if req == "DBIE" and role == "Assistant DBIE":
        low = lowest_current_rating(c, draft["bridge_key"])
        if low is not None and low <= 5:
            return False, None, f"Lowest current rating is {low} (5 or below): the DBIE must review personally (BIH 4.10)."
        return True, "for DBIE", None
    return False, None, f"This draft needs the {req}."


def cost_panel(content):
    """Estimated cost with its basis: bid items, unit prices, assumptions."""
    e = content.get("cost_estimate")
    if not e:
        return
    if "median" not in e:
        ui.card(ui.chip("Cost", ui.GREY) + f"Needs an estimator: {html.escape(e['needs_estimator'])}", ui.GREY)
        return
    lines = "<br>".join(f"{html.escape(x['item_no'])} {html.escape(x['item'].title())}: {x['quantity']:g} {x['unit']} "
                        f"&times; ${x['unit_price_low']:,.0f}&ndash;${x['unit_price_high']:,.0f} "
                        f"({x['bids_seen']} bid{'s' * (x['bids_seen'] > 1)})" for x in e["lines"])
    assum = "; ".join(f"{v['what'].lower()} {v['value']:g} {v['unit']}" for v in e.get("assumptions", {}).values())
    ui.card(ui.chip(f"Est. {costlib.money(e['median'])}", ui.ORANGE)
            + f"<b>{costlib.money(e['low'])} &ndash; {costlib.money(e['high'])}</b> from MassDOT bid prices<br>{lines}",
            ui.ORANGE, meta=(f"Assumes {html.escape(assum)}. " if assum else "") + html.escape(e["excludes"]))


def crew_panel(c, d, content):
    """Job size, crew queue and what a critical job pushes back. Information for the engineer's call."""
    h = content.get("job_hours")
    if h:
        st.caption(f"Job size: about **{h['hours']:g} h** ({h['basis']}).")
    for o in content.get("crew_options", []):
        if not o.get("crew"):
            st.warning(o.get("note", "No crew available."))
            continue
        bl = o.get("backlog") or {}
        wk = bl.get("weeks_of_work") or 0
        col = ui.GREEN if wk < 2 else ui.YELLOW if wk < 5 else ui.RED
        ui.card(f"{ui.chip(f'{wk:g} weeks of work', col)}<b>{html.escape(o['crew'])}</b> · earliest start {o['earliest_start']} · "
                f"{bl.get('queued_orders', '?')} jobs queued ({bl.get('queued_hours', '?')} h) · "
                f"{bl.get('winter_deferred_orders', 0)} put off for winter", col,
                meta=html.escape(o.get("note") or ""))
    bump = content.get("bump_impact")
    if bump:
        st.warning(bump["summary"])
        if bump["suggest_deferring"]:
            st.caption("Routine jobs that could move to make room (oldest first):  \n" + "  \n".join(bump["suggest_deferring"]))
    a = c.execute("SELECT * FROM assignments WHERE draft_id=?", (d["draft_id"],)).fetchone()
    if a:
        st.success(f"Assigned {a['assignment_id']} to {a['crew']}: {a['planned_start']} to {a['planned_end'] or '?'} "
                   f"by {a['created_by']}.")


# ---------------- sidebar: identity ----------------
st.sidebar.markdown("## :orange[Bridge] inspection review")
name = st.sidebar.text_input("Your name", value=st.session_state.get("name", ""), placeholder="e.g. J. Rivera")
role = st.sidebar.selectbox("Role", ROLES)
st.session_state["name"] = name
st.sidebar.caption("Demo identity. Production would use state single sign-on.")
page = st.sidebar.radio("View", ["Decisions", "Queue", "Bridge", "Overdue critical", "Crews", "Costs", "Ask Grok", "Audit log", "Data quality"])
st.sidebar.divider()
st.sidebar.caption("Bridge identities and NBI data are real. Inspection findings are SIMULATED hackathon data, "
                   "not real conditions.")

c = con()
if not c.execute("SELECT COUNT(*) FROM priorities").fetchone()[0]:
    st.error("No data yet. Run `python run_pipeline.py` first.")
    st.stop()
ui.hazard()


# ---------------- decisions (home) ----------------
if page == "Decisions":
    from agent.decide import act as decide_act
    st.header("Decisions")
    st.caption("One decision per bridge: what we do, when, with which crew, how traffic is handled, and what it means for "
               "the public. Built from the inspection findings, MassDOT rules, crew calendar, bid prices, season, holidays "
               "and the bridge inventory. Sign it, change it, or reject it.")
    pf_row = c.execute("SELECT content_json FROM decisions WHERE decision_id='PORTFOLIO'").fetchone()
    rows = c.execute("SELECT * FROM decisions WHERE decision_id!='PORTFOLIO' ORDER BY CASE status WHEN 'signed' THEN 2 "
                     "WHEN 'rejected' THEN 3 ELSE 0 END").fetchall()
    if not pf_row or not rows:
        st.info("No decisions yet. Run `python run_pipeline.py`.")
        st.stop()
    pf = json.loads(pf_row[0])
    decs = [(r, json.loads(r["content_json"])) for r in rows]
    open_ = [(r, d) for r, d in decs if r["status"] in ("proposed", "override")]
    VERDICT_C = {"ACT NOW": ui.RED, "SCHEDULE": ui.ORANGE, "PLAN FOR SEASON": ui.YELLOW}
    ui.kpis([("Act now", sum(d["verdict"] == "ACT NOW" for _, d in open_), ui.RED),
             ("To sign", len(open_), ui.ORANGE),
             ("Critical done by", pd.Timestamp(pf["critical_done_by"]).strftime("%b %d") if pf["critical_done_by"] else "-", ui.RED),
             ("Extra crew needed", len(pf.get("extra_crew_needed", [])), ui.RED if pf.get("extra_crew_needed") else ui.GREEN),
             ("Repair cost", costlib.money(pf["total_cost"]), ui.YELLOW),
             ("Signed", sum(r["status"] == "signed" for r, _ in decs), ui.BLUE)])
    st.write("")

    st.subheader("Crew plan across all bridges")
    st.caption("Every crew, every decision, side by side. Red = critical, orange = scheduled now, yellow = seasonal "
               "(spring or summer low flow), blue = signed. Gaps are free crew time.")
    bars = []
    for r, d in decs:
        if r["status"] == "rejected":
            continue
        for p in d["phases"]:
            if p["crew"] and p["start"]:
                color = "Signed" if r["status"] == "signed" else ("Critical" if p["critical"] else
                                                                  "Now" if p["phase"] == "now" else "Seasonal")
                bars.append({"crew": p["crew"], "start": p["start"],
                             "end": (pd.Timestamp(p["end"]) + pd.Timedelta(days=1)).strftime("%Y-%m-%d"),
                             "bridge": f"{d['town']} {d['bdept']}", "what": p["label"] + ": " + ", ".join(sorted({j['work'] for j in p['jobs']})),
                             "kind": color, "traffic": p["traffic"]["option"] if p["traffic"] else ""})
    gdf = pd.DataFrame(bars)
    if not gdf.empty:
        gscale = alt.Scale(domain=["Critical", "Now", "Seasonal", "Signed"], range=[ui.RED, ui.ORANGE, ui.YELLOW, ui.BLUE])
        today_rule = alt.Chart(pd.DataFrame({"d": [db.TODAY.isoformat()]})).mark_rule(color="#E6E3DC", strokeDash=[4, 4]).encode(x="d:T")
        gantt = alt.Chart(gdf).mark_bar(cornerRadius=3, height=18).encode(
            x=alt.X("start:T", title=None, axis=alt.Axis(format="%b %d", labelColor="#A9ADB4", grid=True, gridColor="#2A2F36")),
            x2="end:T",
            y=alt.Y("crew:N", title=None, axis=alt.Axis(labelColor="#E6E3DC", labelFontSize=12)),
            color=alt.Color("kind:N", scale=gscale, legend=alt.Legend(orient="top", title=None, labelColor="#C9CCD1")),
            tooltip=["bridge", "crew", "what", "traffic", alt.Tooltip("start:T", format="%b %d"), alt.Tooltip("end:T", format="%b %d")])
        st.altair_chart((gantt + today_rule).properties(height=40 * gdf.crew.nunique() + 40)
                        .configure_view(strokeWidth=0).configure(background="transparent"), width="stretch")
        par = pf["crews_in_parallel"][:4]
        st.caption(f"Crews working on these decisions in the next 4 weeks: {', '.join(map(str, par))} of {len(pf['crews'])}. "
                   "In-house crews are booked or held by the winter rule until spring; the contract crews carry the critical work.")

    st.subheader("Decisions waiting for you")
    label = lambda i: (f"{decs[i][1]['verdict']} · #{decs[i][1]['rank']} {decs[i][1]['town']} {decs[i][1]['bdept']}"
                       f"{' · SIGNED' if decs[i][0]['status'] == 'signed' else ' · REJECTED' if decs[i][0]['status'] == 'rejected' else ''}")
    for i, (r, d) in enumerate(decs[:8]):
        if r["status"] not in ("proposed", "override"):
            continue
        p0 = d["phases"][0]
        vh = sum((p["traffic"] or {}).get("vehicle_hours") or 0 for p in d["phases"])
        ui.card(ui.chip(d["verdict"], VERDICT_C[d["verdict"]]) + f"<b>#{d['rank']} {html.escape(d['town'])} {d['bdept']}</b> "
                f"&nbsp;{html.escape(d['name'])}<br>{html.escape(d['headline'])}",
                VERDICT_C[d["verdict"]],
                meta=f"Public delay ~{vh:,} vehicle-hours · {costlib.money(d['total_cost'])} · "
                     f"{d['facts']['adt']:,} vehicles/day · {d['facts']['route_class']}")
    pick = st.selectbox("Open a decision", range(len(decs)), format_func=label)
    r, d = decs[pick]
    st.divider()

    # ---- one decision ----
    vc = VERDICT_C[d["verdict"]]
    st.markdown(ui.chip(d["verdict"], vc) + (ui.chip("signed", ui.BLUE) if r["status"] == "signed" else "")
                + (ui.chip("changed by engineer", ui.YELLOW) if r["status"] == "override" else ""), unsafe_allow_html=True)
    st.markdown(f"### {d['town']} {d['bdept']} {d['bin']}: {d['name']}")
    ui.card(f"<b>Decision.</b> {html.escape(d['headline'])}", vc)
    fx = d["facts"]
    st.caption(f"{fx['adt']:,} vehicles/day · {fx['trucks_pct']:g}% trucks ({fx['trucks_per_day']}/day) · {fx['lanes']} lane(s), "
               f"{fx['direction']} · {fx['route_class']} · detour {fx['detour_km']:g} km · crosses {fx['under']} · risk rank #{d['rank']}")

    left, right = st.columns(2)
    with left:
        st.markdown("#### Why, and why now")
        for p in d["phases"]:
            ui.card(f"<b>{p['label']}</b>: {html.escape(p['why_when'])}", ui.RED if p["critical"] else ui.ORANGE if p["phase"] == "now" else ui.YELLOW)
        for f in d["flags"][:4]:
            ui.card(ui.chip(f["severity"], ui.SEVERITY.get(f["severity"], ui.GREY)) + html.escape(f["message"]),
                    ui.SEVERITY.get(f["severity"], ui.GREY), meta=html.escape(f"{f['rule_cite']} · {f['report_id']}"))
    with right:
        st.markdown("#### What happens")
        for p in d["phases"]:
            when = (f"{pd.Timestamp(p['start']):%a %b %d} - {pd.Timestamp(p['end']):%a %b %d}" if p["start"] else "no crew slot found")
            works = "<br>".join(f"&bull; {html.escape(j['work'])}: {html.escape(j['description'] or '')} ({j['qty']:g} {j['unit']})"
                                for j in p["jobs"])
            ui.card(f"<b>{p['label']} &middot; {when} &middot; {p['crew'] or 'no crew'}</b><br>{works}<br>"
                    f"<b>Traffic:</b> {html.escape(p['traffic']['plan'] if p['traffic'] else 'no feasible plan')}",
                    ui.RED if p["critical"] else ui.ORANGE if p["phase"] == "now" else ui.YELLOW,
                    meta=f"{p['hours']:g} crew-hours · {p['days']} working day(s) · {costlib.money(p['cost'])}"
                         + (f" · {p['cost_unpriced']} item(s) need an estimator" if p["cost_unpriced"] else ""))

    st.markdown("#### Consequences")
    cons = d["consequences"]
    ICONS = [("traffic", "Traffic", ui.ORANGE), ("trucks", "Trucks and detour", ui.ORANGE),
             ("transit", "Transit and school buses", ui.BLUE), ("emergency", "Emergency services", ui.RED),
             ("crews", "Crews and other work", ui.YELLOW), ("cost", "Cost", ui.YELLOW)]
    cols = st.columns(3)
    k = 0
    for key_, title, col in ICONS:
        if cons.get(key_):
            with cols[k % 3]:
                ui.card(f"<b>{title}</b><br>" + "<br>".join(html.escape(x) for x in cons[key_]), col)
            k += 1
    sc = st.columns(2)
    with sc[0]:
        notes = [w for p in d["phases"] for w in p["weather"]]
        ui.card("<b>Season and weather</b><br>" + ("<br>".join(html.escape(x) for x in notes) or "No season limits for this work."), "#5B6B7F")
    with sc[1]:
        notes = [h for p in d["phases"] for h in p["holidays"]]
        ui.card("<b>Holidays and events</b><br>" + ("<br>".join(html.escape(x) for x in notes) or "No holiday windows in the work dates."), "#5B6B7F")

    st.markdown("#### Options considered and not chosen")
    alts = pd.DataFrame(d["alternatives"])
    if not alts.empty:
        st.dataframe(alts.style.map(lambda v: ui.cell(ui.RED) if v in ("not possible", "not allowed") else
                                    ui.cell(ui.YELLOW) if str(v).startswith(("more delay", "not recommended")) else "",
                                    subset=["verdict"]),
                     hide_index=True, width="stretch", column_config={"why": st.column_config.TextColumn(width="large")})
    if d["forms"]:
        st.caption("Paperwork that goes with this decision: " + "; ".join(
            f"{TYPE_LABEL.get(f['type'], f['type'])} ({f['status']}, needs {f['required_role']})" for f in d["forms"])
            + ". Open them in the Bridge view.")

    st.markdown("#### Your call")
    if r["status"] == "signed":
        last = c.execute("SELECT * FROM audit_log WHERE object_id=? AND action='signed_decision' ORDER BY id DESC LIMIT 1",
                         (r["decision_id"],)).fetchone()
        if last:
            st.success(f"Signed by {last['actor']} ({last['role']}) at {last['ts']}. Crews are booked. Hash {last['content_hash'][:16]}…")
    elif r["status"] == "rejected":
        st.warning("Rejected. It will be re-proposed on the next pipeline run if the findings are still open.")
    elif not name.strip():
        st.info("Enter your name in the sidebar to act on this decision.")
    elif role not in ("District Bridge Engineer", "DBIE"):
        st.error("Decisions are signed by the District Bridge Engineer (or the DBIE for inspection-driven critical work).")
    else:
        agree = st.checkbox(decide_act.SCOPE, key=f"dsc-{r['decision_id']}")
        b1, b2, b3 = st.columns([1, 2, 1])
        if b1.button("Sign decision", type="primary", key=f"dsg-{r['decision_id']}"):
            if not agree:
                st.error("Tick the statement first.")
            else:
                decide_act.sign(c, r["decision_id"], name, role)
                st.rerun()
        with b2.popover("Change the traffic plan"):
            p_ = d["phases"][0]
            feas = [o["option"] for o in p_["options"] if o["feasible"] and o["plan"]]
            opt = st.selectbox("Use instead", feas, key=f"dop-{r['decision_id']}")
            why = st.text_input("Reason (required)", key=f"dwr-{r['decision_id']}")
            if st.button("Re-plan with this", key=f"dov-{r['decision_id']}"):
                if not why.strip():
                    st.error("Give a reason.")
                else:
                    decide_act.override(c, r["decision_id"], opt, why, name, role)
                    st.rerun()
        with b3.popover("Reject"):
            why = st.text_input("Reason (required)", key=f"drj-{r['decision_id']}")
            if st.button("Reject decision", key=f"drb-{r['decision_id']}"):
                if not why.strip():
                    st.error("Give a reason.")
                else:
                    decide_act.reject(c, r["decision_id"], why, name, role)
                    st.rerun()

# ---------------- queue ----------------
elif page == "Queue":
    st.header("Risk-ranked queue")
    df = q("""
        SELECT p.rank, p.bridge_key, b.TOWN AS town, trim(b.FACILITY_CARRIED_007) AS carries,
               trim(b.FEATURES_DESC_006A) AS crosses, p.score,
               (SELECT COUNT(*) FROM flags f WHERE f.bridge_key=p.bridge_key AND f.severity='critical' AND f.status='open') AS critical_flags,
               (SELECT COUNT(*) FROM flags f WHERE f.bridge_key=p.bridge_key AND f.severity='high' AND f.status='open') AS high_flags,
               (SELECT COUNT(*) FROM flags f WHERE f.bridge_key=p.bridge_key AND f.status='open') AS all_flags,
               (SELECT COUNT(*) FROM drafts d WHERE d.bridge_key=p.bridge_key AND d.status='draft' AND d.approval_level!='none') AS awaiting_signature,
               p.reasons_json
        FROM priorities p JOIN src.derived_bridges b ON substr(b.STRUCTURE_NUMBER_008,1,9)=p.bridge_key
        ORDER BY p.rank""")
    df["top reason"] = df.reasons_json.map(lambda s: json.loads(s)[0]["why"] if json.loads(s) else "")
    only = st.toggle("Only bridges with open flags", value=True)
    cost_by = {}
    for bk, cj in c.execute("SELECT bridge_key, content_json FROM drafts WHERE type='work_order' AND status!='rejected'"):
        cost_by[bk] = cost_by.get(bk, 0) + ((json.loads(cj).get("cost_estimate") or {}).get("median") or 0)
    df["est_cost"] = df.bridge_key.map(cost_by).fillna(0)
    df["risk"] = ["CRITICAL" if r.critical_flags else "HIGH" if r.high_flags else "WATCH" if r.all_flags else "OK"
                  for r in df.itertuples()]
    view = df[df.all_flags > 0] if only else df
    ui.kpis([("Bridges with critical flags", int((df.critical_flags > 0).sum()), ui.RED),
             ("Bridges with high flags", int(((df.critical_flags == 0) & (df.high_flags > 0)).sum()), ui.ORANGE),
             ("Drafts awaiting a person", int(df.awaiting_signature.sum()), ui.YELLOW),
             ("Bridges ranked", len(df), ui.GREEN)])
    st.write("")
    ui.legend([("Critical: act now", ui.RED), ("High: this cycle", ui.ORANGE), ("Watch", ui.YELLOW), ("No open flags", ui.GREEN)])
    risk_color = {"CRITICAL": ui.RED, "HIGH": ui.ORANGE, "WATCH": ui.YELLOW, "OK": ui.GREEN}
    cols = ["rank", "risk", "bridge_key", "town", "carries", "crosses", "score", "critical_flags", "high_flags",
            "all_flags", "awaiting_signature", "est_cost", "top reason"]
    styled = (view[cols].style
              .map(lambda v: ui.cell(risk_color[v]), subset=["risk"])
              .map(lambda v: ui.cell(ui.RED) if v else "", subset=["critical_flags"])
              .map(lambda v: ui.cell(ui.ORANGE) if v else "", subset=["high_flags"]))
    st.dataframe(styled, hide_index=True, width="stretch", height=520,
                 column_config={"score": st.column_config.ProgressColumn("score", format="%.0f", min_value=0,
                                                                         max_value=float(df.score.max())),
                                "bridge_key": "bridge", "critical_flags": "critical", "high_flags": "high",
                                "all_flags": "all flags", "awaiting_signature": "to sign",
                                "est_cost": st.column_config.NumberColumn("est. repair cost", format="dollar")})
    pick = st.selectbox("Open a bridge", view.bridge_key, format_func=lambda k: f"{k} - {df.set_index('bridge_key').town[k]}")
    if st.button("Open"):
        st.session_state["bridge"] = pick
        st.info("Switch to the Bridge view in the sidebar.")

# ---------------- bridge ----------------
elif page == "Bridge":
    keys = q("SELECT bridge_key FROM priorities ORDER BY rank").bridge_key.tolist()
    default = keys.index(st.session_state.get("bridge", keys[0])) if st.session_state.get("bridge") in keys else 0
    key = st.selectbox("Bridge", keys, index=default,
                       format_func=lambda k: f"#{keys.index(k) + 1}  {k[0]}-{k[1:3]}-{k[3:6]} {k[6:]}")
    st.session_state["bridge"] = key
    b = c.execute("SELECT * FROM src.derived_bridges WHERE substr(STRUCTURE_NUMBER_008,1,9)=?", (key,)).fetchone()
    pr = c.execute("SELECT * FROM priorities WHERE bridge_key=?", (key,)).fetchone()
    st.header(f"{b['TOWN']}: {' '.join(b['FACILITY_CARRIED_007'].split())} over {' '.join(b['FEATURES_DESC_006A'].split())}")
    sev = [r[0] for r in c.execute("SELECT severity FROM flags WHERE bridge_key=? AND status='open'", (key,))]
    worst = next((s_ for s_ in ("critical", "high", "medium") if s_ in sev), "ok")
    st.markdown(ui.chip({"critical": "Critical", "high": "High", "medium": "Watch", "ok": "No open flags"}[worst],
                        ui.SEVERITY[worst])
                + ui.chip(f"{sev.count('critical')} critical", ui.RED) * bool(sev.count("critical"))
                + ui.chip(f"{sev.count('high')} high", ui.ORANGE) * bool(sev.count("high"))
                + ui.chip(f"{sev.count('medium')} watch", ui.YELLOW) * bool(sev.count("medium")),
                unsafe_allow_html=True)
    m = st.columns(6)
    m[0].metric("Risk rank", f"#{pr['rank']}")
    m[1].metric("Score", f"{pr['score']:.0f}")
    m[2].metric("Daily traffic", f"{int(b['ADT_029']):,}")
    m[3].metric("Detour", f"{b['DETOUR_KILOS_019']} km")
    m[4].metric("Scour code (113)", b["SCOUR_CRITICAL_113"])
    m[5].metric("Built", b["YEAR_BUILT_027"])
    with st.expander("Why it ranks here", expanded=True):
        for r in json.loads(pr["reasons_json"]):
            st.write(f"**+{r['points']:g}** {r['why']}")

    reps = q("SELECT * FROM reports WHERE bridge_key=? ORDER BY insp_date DESC", key)
    if reps.empty:
        st.info("No inspection report in the dataset for this bridge; ranking uses inventory data only.")
    flags = q("SELECT * FROM flags WHERE bridge_key=? ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END", key)
    st.subheader(f"Flags ({len(flags)})")
    for _, f in flags.iterrows():
        col = ui.SEVERITY.get(f.severity, ui.GREY)
        ui.card(ui.chip(f.severity, col) + f"<b>{f.rule_id}</b> &nbsp;{html.escape(f.message)}", col,
                meta=f"{html.escape(f.rule_cite)} · {html.escape(f.report_id)}")

    if not reps.empty:
        st.subheader("Ratings: report vs inventory")
        cur = reps[(reps.is_prior == 0) & reps.extract_method.isin(["regex", "grok_text"])]
        if not cur.empty:
            rid = cur.iloc[0].report_id
            rr = {r["item"]: r["rating"] for r in c.execute("SELECT item, rating FROM findings WHERE report_id=? AND kind='rating'", (rid,))}
            st.dataframe(pd.DataFrame([{"item": i, "component": n, "latest report": rr.get(i), "inventory (NBI 2025)": b[col],
                                        "differs": "yes" if rr.get(i) != b[col] else ""} for i, (n, col) in RATING_ITEMS.items()]),
                         hide_index=True)

        st.subheader("Findings and source")
        rid = st.selectbox("Report", reps.report_id.tolist(),
                           format_func=lambda r: f"{r}  ({'prior cycle' if reps.set_index('report_id').is_prior[r] else 'current'})")
        rep = reps.set_index("report_id").loc[rid]
        if rep.source_label == "SIMULATED":
            st.warning("SIMULATED DATA: synthetic inspection report for the hackathon, not a real inspection.")
        elif rep.extract_method == "grok_text":
            st.warning("REAL town report, read by Grok. Every row needs a human check against the source page.")
        fnd = q("SELECT finding_id, page, item, element, description, qty, unit, severity_raw AS severity, urgency_raw AS urgency, "
                "deficiency_code, urgency_code, needs_review FROM findings WHERE report_id=? AND kind='deficiency'", rid)
        left, right = st.columns([3, 2])
        with left:
            st.dataframe(fnd.drop(columns=["finding_id"]), hide_index=True, width="stretch")
            if rep.recommendations:
                st.caption("Report recommendations")
                st.text(rep.recommendations)
        with right:
            pages = sorted(set(fnd.page.dropna().astype(int).tolist()) | {1, 2})
            pg = st.selectbox("Source page", pages)
            try:
                st.image(page_image(rep.file_path, int(pg)), caption=f"{rid}, page {pg}", width="stretch")
            except Exception as e:
                st.caption(f"Could not render page: {e}")

    st.subheader("Drafts for review")
    drafts = c.execute("SELECT * FROM drafts WHERE bridge_key=? ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, type", (key,)).fetchall()
    if not drafts:
        st.caption("No drafts for this bridge.")
    for d in drafts:
        content = json.loads(d["content_json"])
        title = f"{TYPE_LABEL.get(d['type'], d['type'])} · {d['status'].upper()} · needs {d['required_role']} ({d['approval_level'].replace('_', ' ')})"
        with st.expander(title, icon=DRAFT_ICON.get(d["status"]),
                         expanded=d["status"] == "draft" and d["type"] in ("critical_deficiency_form", "work_order")):
            st.write(content.get("summary"))
            if d["type"] == "work_order":
                cost_panel(content)
                crew_panel(c, d, content)
            st.json(content, expanded=False)
            if d["status"] != "draft":
                last = c.execute("SELECT * FROM audit_log WHERE object_id=? ORDER BY id DESC LIMIT 1", (d["draft_id"],)).fetchone()
                if last:
                    st.success(f"{last['action']} by {last['actor']} ({last['role']}) at {last['ts']}. Hash {last['content_hash'][:16]}…"
                               if last["content_hash"] else f"{last['action']} by {last['actor']}")
                if d["status"] in ("approved", "signed"):
                    from agent.actions.export import draft_pdf
                    st.download_button("Download PDF", draft_pdf(c, d["draft_id"]), mime="application/pdf",
                                       file_name=f"{d['type']}_{d['bridge_key']}.pdf", key=f"pdf-{d['draft_id']}")
                continue
            if d["approval_level"] == "none":
                st.caption("Information only. No signature needed.")
                continue
            ok, sign_as, why = can_sign(c, d, role)
            if not name.strip():
                st.info("Enter your name in the sidebar to act on drafts.")
                continue
            if not ok:
                st.error(why)
                continue
            k = d["draft_id"]
            edited = st.text_area("Edit summary (optional)", value=content.get("summary", ""), key=f"e-{k}")
            reason = st.text_input("Reason (required to reject or edit)", key=f"r-{k}")
            agree = True
            if d["approval_level"] == "formal_signature":
                agree = st.checkbox(SCOPE, key=f"s-{k}")
            crew = None
            opts = [o["crew"] for o in content.get("crew_options", []) if o.get("crew")]
            if d["type"] == "work_order" and opts:
                crew = st.selectbox("Assign to crew", opts, key=f"c-{k}",
                                    help="Approving creates a new work order for this crew.")
            a, e_, r_ = st.columns(3)
            who = f"{name} {sign_as}" if sign_as == "for DBIE" else name
            if a.button("Sign" if d["approval_level"] == "formal_signature" else "Approve", key=f"a-{k}", type="primary"):
                if not agree:
                    st.error("Tick the signature statement first.")
                else:
                    action = "signed" if d["approval_level"] == "formal_signature" else "approved"
                    db.audit(c, who, role, action, k, content=content, detail={"scope": SCOPE if action == "signed" else None})
                    c.execute("UPDATE drafts SET status=? WHERE draft_id=?", (action, k))
                    if crew:
                        crewlib.assign(c, k, content, crew, who, role)
                    c.commit()
                    st.rerun()
            if e_.button("Save edit", key=f"ed-{k}"):
                if not reason.strip():
                    st.error("Give a reason for the edit.")
                elif edited == content.get("summary"):
                    st.error("Nothing changed.")
                else:
                    new = {**content, "summary": edited}
                    db.audit(c, who, role, "edited", k, content=new, reason=reason,
                             detail={"original_hash": db.sha256(content), "original_summary": content.get("summary")})
                    c.execute("UPDATE drafts SET content_json=? WHERE draft_id=?", (json.dumps(new), k))
                    c.commit()
                    st.rerun()
            if r_.button("Reject", key=f"rj-{k}"):
                if not reason.strip():
                    st.error("A reason is required to reject.")
                else:
                    db.audit(c, who, role, "rejected", k, content=content, reason=reason)
                    c.execute("UPDATE drafts SET status='rejected' WHERE draft_id=?", (k,))
                    c.commit()
                    st.rerun()

# ---------------- overdue ----------------
elif page == "Overdue critical":
    st.header("Critical deficiencies past the 1-month follow-up (BIH 4.7.3)")
    rows = []
    for d in c.execute("SELECT * FROM drafts WHERE type='critical_deficiency_form'"):
        j = json.loads(d["content_json"])
        rows.append({"bridge": j["bdept"] + " " + j["bin"], "town": j["town"], "finding": j["summary"][:110],
                     "reported": j["reported_on"], "follow-up due": j["follow_up_due"], "days overdue": j["overdue_days"],
                     "form status": d["status"]})
    df = pd.DataFrame(rows).sort_values("days overdue", ascending=False)
    open_ = df[df["form status"] == "draft"]
    ui.kpis([("Critical findings without a signed form", len(open_), ui.RED),
             ("Bridges affected", open_.bridge.nunique(), ui.ORANGE),
             ("Worst: days overdue", int(open_["days overdue"].max()) if len(open_) else 0, ui.RED),
             ("Forms signed", int((df["form status"] != "draft").sum()), ui.BLUE)])
    st.write("")
    ui.legend([("Over a year late", ui.RED), ("Over 90 days", ui.ORANGE), ("Late", ui.YELLOW), ("Form signed", ui.BLUE)])
    late = lambda v: ui.cell(ui.RED if v > 365 else ui.ORANGE if v > 90 else ui.YELLOW) if v and v > 0 else ""
    df = df[["bridge", "town", "days overdue", "form status", "follow-up due", "reported", "finding"]]
    st.dataframe(df.style.map(late, subset=["days overdue"])
                 .map(lambda v: ui.cell(ui.BLUE) if v != "draft" else ui.cell(ui.YELLOW), subset=["form status"]),
                 hide_index=True, width="stretch",
                 column_config={"finding": st.column_config.TextColumn(width="large")})

# ---------------- crews ----------------
elif page == "Crews":
    st.header("Crew availability")
    st.caption("Pick the work and the job size. The board shows who can take it, week by week. "
               "Simulated crew calendar and work orders, plus work orders created in this app.")
    f1, f2, f3, f4 = st.columns([2.2, 1.3, 1, 1.3])
    need = f1.selectbox("Work needed", list(crewlib.NEEDS))
    district = f2.selectbox("District", ["All districts", "District 1", "District 6"])
    job = f3.number_input("Job size (hours)", min_value=4, max_value=400, value=40, step=4)
    weeks = f4.slider("Weeks ahead", 8, 26, 16)
    rows = pd.DataFrame(crewlib.availability(c, weeks, need))
    if district != "All districts":
        rows = rows[rows.district == district]
    rows["wk"] = pd.to_datetime(rows.week).dt.strftime("%b %d")
    STATE_COLORS = {crewlib.OPEN: ui.GREEN, crewlib.QUEUE: ui.YELLOW, crewlib.ASSIGNED: ui.BLUE,
                    crewlib.BOOKED: ui.RED, crewlib.WINTER: "#5B6B7F", crewlib.CANT: "#2E333A"}

    # best fit: earliest continuous slot for the job, per crew
    fits = []
    for crew in rows.crew.unique():
        cr = rows[rows.crew == crew]
        if (cr.state == crewlib.CANT).all():
            fits.append((crew, None, "Can't do this work", "#2E333A", 999))
            continue
        slot = crewlib.earliest_slot(cr.to_dict("records"), crew, job)
        if not slot:
            fits.append((crew, None, f"No slot in {weeks} weeks", ui.RED, 998))
            continue
        wait = (pd.Timestamp(slot[0]) - pd.Timestamp(db.TODAY)).days // 7
        color = ui.GREEN if wait <= 2 else ui.YELLOW if wait <= 6 else ui.ORANGE
        fits.append((crew, slot, f"Start {pd.Timestamp(slot[0]):%b %d} · done {pd.Timestamp(slot[1]) + pd.Timedelta(days=4):%b %d}",
                     color, wait))
    fits.sort(key=lambda x: x[4])
    st.subheader(f"Who can take a {job} h job")
    cols = st.columns(min(4, len(fits)) or 1)
    for i, (crew, slot, text, color, _) in enumerate(fits):
        with cols[i % len(cols)]:
            per = rows[rows.crew == crew].iloc[0]
            ui.card(f"<b>{crew}</b><br>{html.escape(text)}", color,
                    meta=f"{per.per_week:g} h/wk · booked to {pd.Timestamp(per.booked_through):%b %d}")

    st.subheader("Week by week")
    ui.legend([(k, v) for k, v in STATE_COLORS.items()])
    pick = alt.selection_point(fields=["crew"], name="pick")
    base = alt.Chart(rows).encode(
        x=alt.X("wk:O", title=None, sort=list(dict.fromkeys(rows.wk)),
                axis=alt.Axis(labelAngle=0, labelColor="#A9ADB4", domain=False, ticks=False)),
        y=alt.Y("crew:N", title=None, axis=alt.Axis(labelColor="#E6E3DC", labelFontSize=13, domain=False, ticks=False)))
    cells = base.mark_rect(cornerRadius=3, stroke="#15181C", strokeWidth=3).encode(
        color=alt.Color("state:N", legend=None, scale=alt.Scale(domain=list(STATE_COLORS), range=list(STATE_COLORS.values()))),
        opacity=alt.condition(pick, alt.value(1), alt.value(0.35)),
        tooltip=[alt.Tooltip("crew:N"), alt.Tooltip("wk:N", title="week of"), alt.Tooltip("state:N"),
                 alt.Tooltip("used_h:Q", title="hours used"), alt.Tooltip("free_h:Q", title="hours free"),
                 alt.Tooltip("booked_through:N", title="booked through")]).add_params(pick)
    labels = base.mark_text(fontSize=11, fontWeight=600, color="#15181C").encode(
        text=alt.condition("datum.free_h > 0", alt.Text("free_h:Q", format=".0f"), alt.value("")))
    chart = (cells + labels).properties(height=46 * rows.crew.nunique() + 30).configure_view(strokeWidth=0)\
        .configure(background="transparent")
    event = st.altair_chart(chart, on_select="rerun", key="board", width="stretch")
    st.caption("Numbers are free hours that week. Hover a cell for detail; click a crew to see its queue.")

    chosen = [p_["crew"] for p_ in (event.selection.get("pick") or [])] if event else []
    crew = chosen[0] if chosen else fits[0][0]
    st.subheader(f"{crew}: queue")
    b = crewlib.backlog(c, crew)
    cal = c.execute("SELECT * FROM src.simulated_crews_calendar WHERE CREW=?", (crew,)).fetchone()
    load = b["weeks_of_work"] or 0
    ui.kpis([("Queued jobs", b["queued_orders"], ui.YELLOW), ("Queued hours", b["queued_hours"], ui.YELLOW),
             ("Weeks of work", load, ui.GREEN if load < 2 else ui.YELLOW if load < 5 else ui.RED),
             ("Put off for winter", b["winter_deferred_orders"], "#5B6B7F")])
    st.caption(f"Can do: {cal['CAN_DO']}. Cannot do: {cal['CANNOT_DO']}. Winter: {cal['WINTER_RESTRICTION']}.")
    qdf = pd.DataFrame(b["queue"])
    if not qdf.empty:
        cat = {"Emergency": ui.RED, "Repair": ui.ORANGE, "Preventive": ui.GREEN, "Routine": ui.GREEN}
        st.dataframe(qdf.style.map(lambda v: ui.cell(cat.get(v, ui.GREY)), subset=["CATEGORY"]),
                     hide_index=True, width="stretch")
    a = q("SELECT assignment_id, bridge_key, crew, priority, work_type, est_hours, planned_start, planned_end, "
          "created_by, created_at, description FROM assignments ORDER BY created_at DESC")
    st.subheader("Work orders created in this app")
    if a.empty:
        st.caption("None yet. Sign a work-order draft and pick a crew.")
    else:
        st.dataframe(a.style.map(lambda v: ui.cell(ui.RED if v == "Emergency" else ui.ORANGE), subset=["priority"]),
                     hide_index=True, width="stretch")

# ---------------- costs ----------------
elif page == "Costs":
    st.header("Repair cost and budget")
    st.caption("Estimates use real MassDOT bid prices (3 contracts, 2026). Report quantities are converted to bid units "
               "with the assumptions below; change them and every number updates. " + costlib.EXCLUDES)
    f1, f2, f3 = st.columns([1.2, 1.2, 2])
    district = f1.selectbox("District", ["All districts", "01", "06"],
                            format_func=lambda d: d if d.startswith("All") else f"District {int(d)}")
    budget = f2.number_input("Budget available ($)", min_value=0, value=1_000_000, step=100_000, format="%d")
    sev_pick = f3.multiselect("Severity", ["Critical", "Severe", "Moderate", "Minor"], default=["Critical", "Severe"])
    with st.expander("Assumptions (edit to see the effect)", icon=":material/tune:"):
        a = {}
        cols = st.columns(3)
        for i, (k, (dv, unit, what)) in enumerate(costlib.ASSUMPTIONS.items()):
            a[k] = cols[i % 3].number_input(f"{what} ({unit})", value=float(dv), min_value=0.0, step=0.5, key=f"as-{k}")
    rows = []
    for d in c.execute("SELECT d.*, p.rank FROM drafts d JOIN priorities p USING(bridge_key) "
                       "WHERE d.type='work_order' AND d.status!='rejected'"):
        j = json.loads(d["content_json"])
        fnd = c.execute("SELECT element, qty, unit, description FROM findings WHERE finding_id=?",
                        (j["finding"]["finding_id"],)).fetchone()
        if not fnd or j.get("severity") not in sev_pick or (district[0] != "A" and j.get("district") != district):
            continue
        e = costlib.estimate(fnd["element"], fnd["qty"], fnd["unit"], j["severity"] == "Critical", a, fnd["description"] or "")
        rows.append({"rank": d["rank"], "bridge": f"{j['bdept']} {j['bin']}", "town": j["town"], "severity": j["severity"],
                     "work": f"{fnd['element']}: {fnd['description']} ({fnd['qty']:g} {fnd['unit']})",
                     "low": e.get("low"), "mid": e.get("median"), "high": e.get("high"),
                     "priced with": "; ".join(f"{x['item']} {x['quantity']:g} {x['unit']}" for x in e.get("lines", []))
                     or e.get("needs_estimator"), "status": d["status"]})
    if not rows:
        st.info("No work orders match these filters.")
        st.stop()
    df = pd.DataFrame(rows)
    sev_order = {"Critical": 0, "Severe": 1, "Moderate": 2, "Minor": 3}
    df = df.sort_values(by=["severity", "rank"], key=lambda s_: s_.map(sev_order) if s_.name == "severity" else s_)
    priced = df[df.mid.notna()].copy()
    priced["cumulative"] = priced.mid.cumsum()
    priced["funded"] = priced.cumulative <= budget
    df = df.merge(priced[["cumulative", "funded"]], left_index=True, right_index=True, how="left")
    crit_unfunded = int(((df.severity == "Critical") & (df.funded == False)).sum())  # noqa: E712
    ui.kpis([("Repair backlog", costlib.money(priced.mid.sum()), ui.ORANGE),
             ("Critical work", costlib.money(priced[priced.severity == "Critical"].mid.sum()), ui.RED),
             ("Funded", f"{int(priced.funded.sum())} of {len(priced)}", ui.GREEN),
             ("Critical unfunded", crit_unfunded, ui.RED if crit_unfunded else ui.GREEN),
             ("Need estimator", int(df.mid.isna().sum()), ui.GREY)])
    st.write("")
    st.subheader("Funding line")
    st.caption("Work in priority order: critical first, then by bridge risk rank. Bars are median estimates; whiskers show "
               "the low-high range across bids. Everything left of the line fits the budget.")
    ui.legend([("Critical", ui.RED), ("Severe", ui.ORANGE), ("Moderate", ui.YELLOW), ("Minor", ui.GREEN),
               ("Beyond budget (faded)", "#3A3F47")])
    ch = priced.reset_index(drop=True).reset_index().rename(columns={"index": "n"})
    ch["n"] += 1
    sev_scale = alt.Scale(domain=["Critical", "Severe", "Moderate", "Minor"], range=[ui.RED, ui.ORANGE, ui.YELLOW, ui.GREEN])
    base = alt.Chart(ch).encode(x=alt.X("n:O", title="work order, in priority order",
                                        axis=alt.Axis(labels=False, ticks=False, titleColor="#A9ADB4")))
    bars = base.mark_bar(cornerRadiusTopLeft=2, cornerRadiusTopRight=2).encode(
        y=alt.Y("mid:Q", title="median estimate ($)", axis=alt.Axis(format="$,.0s", titleColor="#A9ADB4", labelColor="#A9ADB4")),
        color=alt.Color("severity:N", scale=sev_scale, legend=None),
        opacity=alt.condition("datum.funded", alt.value(1), alt.value(0.25)),
        tooltip=["bridge", "town", "severity", "work", alt.Tooltip("low:Q", format="$,.0f"),
                 alt.Tooltip("mid:Q", format="$,.0f"), alt.Tooltip("high:Q", format="$,.0f"),
                 alt.Tooltip("cumulative:Q", format="$,.0f"), "priced with"])
    whisk = base.mark_rule(color="#A9ADB4", opacity=.6).encode(y="low:Q", y2="high:Q")
    layers = bars + whisk
    cut = int(ch.funded.sum())
    if 0 < cut < len(ch):
        layers += alt.Chart(pd.DataFrame({"n": [cut]})).mark_rule(color=ui.YELLOW, strokeWidth=2, strokeDash=[6, 4]) \
            .encode(x=alt.X("n:O"), )
    st.altair_chart(layers.properties(height=320).configure_view(strokeWidth=0).configure(background="transparent"),
                    width="stretch")

    st.subheader("By bridge")
    byb = priced.groupby(["bridge", "town"], as_index=False).agg(mid=("mid", "sum"), jobs=("mid", "size"),
                                                                worst=("severity", lambda s_: min(s_, key=sev_order.get)))
    byb = byb.sort_values("mid", ascending=False).head(15)
    st.altair_chart(alt.Chart(byb).mark_bar(cornerRadiusEnd=3).encode(
        y=alt.Y("bridge:N", sort="-x", title=None, axis=alt.Axis(labelColor="#E6E3DC")),
        x=alt.X("mid:Q", title="median estimate ($)", axis=alt.Axis(format="$,.0s", labelColor="#A9ADB4", titleColor="#A9ADB4")),
        color=alt.Color("worst:N", scale=sev_scale, legend=None),
        tooltip=["bridge", "town", "jobs", alt.Tooltip("mid:Q", format="$,.0f"), "worst"])
        .properties(height=28 * len(byb) + 20).configure_view(strokeWidth=0).configure(background="transparent"),
        width="stretch")

    st.subheader("Work orders")
    sev_c = {"Critical": ui.RED, "Severe": ui.ORANGE, "Moderate": ui.YELLOW, "Minor": ui.GREEN}
    show = df[["rank", "bridge", "town", "severity", "mid", "low", "high", "funded", "cumulative", "work", "priced with", "status"]].copy()
    show["funded"] = show.funded.map({True: "funded", False: "over budget"}).fillna("needs estimator")
    fund_c = {"funded": ui.GREEN, "over budget": ui.RED}
    money_col = lambda label: st.column_config.NumberColumn(label, format="dollar")
    st.dataframe(show.style.map(lambda v: ui.cell(sev_c.get(v, ui.GREY)), subset=["severity"])
                 .map(lambda v: ui.cell(fund_c.get(v, ui.GREY)), subset=["funded"]),
                 hide_index=True, width="stretch",
                 column_config={"work": st.column_config.TextColumn(width="large"), "mid": money_col("median"),
                                "low": money_col("low"), "high": money_col("high"), "cumulative": money_col("cumulative")})

# ---------------- ask grok ----------------
elif page == "Ask Grok":
    from agent.app import chat
    from agent.common import grok
    st.header("Ask about the queue")
    st.caption("Grok reads the same tables you see, through read-only lookups. It cannot sign, approve or assign. "
               "Every question and answer goes to the audit log.")
    if not grok.ready("text"):
        st.info("Set XAI_API_KEY and GROK_TEXT_MODEL (or GROK_VISION_MODEL) in .env, then restart the app.")
        st.stop()
    if not name.strip():
        st.info("Enter your name in the sidebar first.")
        st.stop()
    hist = st.session_state.setdefault("chat", [])
    for m in hist:
        with st.chat_message(m["role"]):
            st.markdown(m["content"])
    st.caption("Try: Which critical findings are overdue? · Why is Ashfield ranked high? · Which crew can take scour work in District 1?")
    if prompt := st.chat_input("Ask a question"):
        with st.chat_message("user"):
            st.markdown(prompt)
        with st.chat_message("assistant"):
            with st.spinner("Looking it up"):
                try:
                    answer, trace = chat.ask(c, hist[-8:], prompt, name, role)
                except Exception as e:
                    answer, trace = f"Grok call failed: {e}", []
            st.markdown(answer)
            if trace:
                st.caption("Looked up: " + ", ".join(f"{t['tool']}({', '.join(f'{k}={v}' for k, v in t['args'].items())})" for t in trace))
        hist += [{"role": "user", "content": prompt}, {"role": "assistant", "content": answer}]

# ---------------- audit ----------------
elif page == "Audit log":
    st.header("Audit log (append-only)")
    st.caption("Every agent run, edit, approval, signature and rejection. The database refuses updates and deletes on this table.")
    df = q("SELECT id, ts, actor, role, action, object_id, content_hash, reason, model FROM audit_log ORDER BY id DESC")
    st.dataframe(df, hide_index=True, width="stretch")
    st.subheader("Verify a signature")
    signed = q("SELECT id, object_id, content_hash FROM audit_log WHERE action IN ('signed','approved') ORDER BY id DESC")
    if signed.empty:
        st.caption("Nothing signed yet.")
    else:
        sid = st.selectbox("Signature", signed.id, format_func=lambda i: f"#{i} {signed.set_index('id').object_id[i]}")
        row = signed.set_index("id").loc[sid]
        cur = c.execute("SELECT content_json FROM drafts WHERE draft_id=?", (row.object_id,)).fetchone()
        if cur and db.sha256(json.loads(cur[0])) == row.content_hash:
            st.success(f"Content matches the signed hash {row.content_hash[:24]}…")
        else:
            st.error("Content has changed since it was signed.")

# ---------------- data quality ----------------
elif page == "Data quality":
    st.header("Extraction quality")
    st.dataframe(q("SELECT extract_method, is_prior, COUNT(*) AS reports, MIN(extract_confidence) AS min_confidence "
                   "FROM reports GROUP BY 1,2"), hide_index=True)
    st.subheader("Findings flagged for human check")
    st.dataframe(q("SELECT report_id, page, raw_text, confidence FROM findings WHERE needs_review=1"), hide_index=True, width="stretch")
    scans = q("SELECT report_id FROM reports WHERE extract_method='grok_vision'")
    if scans.empty:
        st.info("Scanned reports not extracted yet. Set XAI_API_KEY and GROK_VISION_MODEL, then run "
                "`python -m agent.ingest.extract_scans`.")
    else:
        from agent.ingest.extract_scans import compare
        rows = []
        for rid in scans.report_id:
            m, t = compare(c, rid)
            rows.append({"scan": rid, "fields matched": m, "fields": t, "match %": round(100 * m / max(t, 1), 1)})
        st.dataframe(pd.DataFrame(rows), hide_index=True)
