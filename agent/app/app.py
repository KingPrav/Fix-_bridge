"""D: engineer review and signature app.

Run: streamlit run agent/app/app.py
Writes only drafts.status / drafts.content_json (on edit) and audit_log (insert only).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import pandas as pd
import pypdfium2 as pdfium
import streamlit as st

from agent.common import db
from agent.common.codes import RATING_ITEMS

st.set_page_config(page_title="Bridge inspection review", layout="wide")

ROLES = ["DBIE", "Assistant DBIE", "District Bridge Engineer", "District Highway Director"]
SCOPE = ("I reviewed the agent's findings and the source report per MassDOT BIH 4.10. "
         "This signature does not certify the field inspection itself.")
TYPE_LABEL = {
    "work_order": "Work order", "critical_deficiency_form": "Critical deficiency form",
    "scour_113_reeval_request": "Item 113 scour re-evaluation", "si_a_correction": "Inventory (SI&A) correction",
    "post_flood_inspection": "Post-flood inspection request", "town_letter": "Letter to town",
    "small_bridge_program": "Small Bridge Program eligibility",
}
SEV_ICON = {"critical": ":red[critical]", "high": ":orange[high]", "medium": ":blue[medium]"}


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
    rep = c.execute("SELECT report_id FROM reports WHERE bridge_key=? AND is_prior=0 AND extract_method='regex' "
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


# ---------------- sidebar: identity ----------------
st.sidebar.title("Bridge inspection review")
name = st.sidebar.text_input("Your name", value=st.session_state.get("name", ""), placeholder="e.g. J. Rivera")
role = st.sidebar.selectbox("Role", ROLES)
st.session_state["name"] = name
st.sidebar.caption("Demo identity. Production would use state single sign-on.")
page = st.sidebar.radio("View", ["Queue", "Bridge", "Overdue critical", "Audit log", "Data quality"])
st.sidebar.divider()
st.sidebar.caption("Bridge identities and NBI data are real. Inspection findings are SIMULATED hackathon data, "
                   "not real conditions.")

c = con()
if not c.execute("SELECT COUNT(*) FROM priorities").fetchone()[0]:
    st.error("No data yet. Run `python run_pipeline.py` first.")
    st.stop()


# ---------------- queue ----------------
if page == "Queue":
    st.header("Risk-ranked queue")
    df = q("""
        SELECT p.rank, p.bridge_key, b.TOWN AS town, trim(b.FACILITY_CARRIED_007) AS carries,
               trim(b.FEATURES_DESC_006A) AS crosses, p.score,
               (SELECT COUNT(*) FROM flags f WHERE f.bridge_key=p.bridge_key AND f.severity='critical' AND f.status='open') AS critical_flags,
               (SELECT COUNT(*) FROM flags f WHERE f.bridge_key=p.bridge_key AND f.status='open') AS all_flags,
               (SELECT COUNT(*) FROM drafts d WHERE d.bridge_key=p.bridge_key AND d.status='draft' AND d.approval_level!='none') AS awaiting_signature,
               p.reasons_json
        FROM priorities p JOIN src.derived_bridges b ON substr(b.STRUCTURE_NUMBER_008,1,9)=p.bridge_key
        ORDER BY p.rank""")
    df["top reason"] = df.reasons_json.map(lambda s: json.loads(s)[0]["why"] if json.loads(s) else "")
    only = st.toggle("Only bridges with open flags", value=True)
    view = df[df.all_flags > 0] if only else df
    c1, c2, c3 = st.columns(3)
    c1.metric("Bridges with critical flags", int((df.critical_flags > 0).sum()))
    c2.metric("Drafts awaiting a human", int(df.awaiting_signature.sum()))
    c3.metric("Bridges ranked", len(df))
    st.dataframe(view.drop(columns=["reasons_json"]), hide_index=True, use_container_width=True,
                 column_config={"score": st.column_config.NumberColumn(format="%.0f")})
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
        st.markdown(f"{SEV_ICON.get(f.severity, f.severity)} **{f.rule_id}** · {f.message}  \n"
                    f"<small>Rule: {f.rule_cite} · report {f.report_id}</small>", unsafe_allow_html=True)

    if not reps.empty:
        st.subheader("Ratings: report vs inventory")
        cur = reps[(reps.is_prior == 0) & (reps.extract_method == "regex")]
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
        fnd = q("SELECT finding_id, page, item, element, description, qty, unit, severity_raw AS severity, urgency_raw AS urgency, "
                "deficiency_code, urgency_code, needs_review FROM findings WHERE report_id=? AND kind='deficiency'", rid)
        left, right = st.columns([3, 2])
        with left:
            st.dataframe(fnd.drop(columns=["finding_id"]), hide_index=True, use_container_width=True)
            if rep.recommendations:
                st.caption("Report recommendations")
                st.text(rep.recommendations)
        with right:
            pages = sorted(set(fnd.page.dropna().astype(int).tolist()) | {1, 2})
            pg = st.selectbox("Source page", pages)
            try:
                st.image(page_image(rep.file_path, int(pg)), caption=f"{rid}, page {pg}", use_container_width=True)
            except Exception as e:
                st.caption(f"Could not render page: {e}")

    st.subheader("Drafts for review")
    drafts = c.execute("SELECT * FROM drafts WHERE bridge_key=? ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, type", (key,)).fetchall()
    if not drafts:
        st.caption("No drafts for this bridge.")
    for d in drafts:
        content = json.loads(d["content_json"])
        title = f"{TYPE_LABEL.get(d['type'], d['type'])} · {d['status'].upper()} · needs {d['required_role']} ({d['approval_level'].replace('_', ' ')})"
        with st.expander(title, expanded=d["status"] == "draft" and d["type"] in ("critical_deficiency_form", "work_order")):
            st.write(content.get("summary"))
            st.json(content, expanded=False)
            if d["status"] != "draft":
                last = c.execute("SELECT * FROM audit_log WHERE object_id=? ORDER BY id DESC LIMIT 1", (d["draft_id"],)).fetchone()
                if last:
                    st.success(f"{last['action']} by {last['actor']} ({last['role']}) at {last['ts']}. Hash {last['content_hash'][:16]}…"
                               if last["content_hash"] else f"{last['action']} by {last['actor']}")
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
            a, e_, r_ = st.columns(3)
            who = f"{name} {sign_as}" if sign_as == "for DBIE" else name
            if a.button("Sign" if d["approval_level"] == "formal_signature" else "Approve", key=f"a-{k}", type="primary"):
                if not agree:
                    st.error("Tick the signature statement first.")
                else:
                    action = "signed" if d["approval_level"] == "formal_signature" else "approved"
                    db.audit(c, who, role, action, k, content=content, detail={"scope": SCOPE if action == "signed" else None})
                    c.execute("UPDATE drafts SET status=? WHERE draft_id=?", (action, k))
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
    st.metric("Open critical findings without a signed form", int((df["form status"] == "draft").sum()))
    st.dataframe(df, hide_index=True, use_container_width=True)

# ---------------- audit ----------------
elif page == "Audit log":
    st.header("Audit log (append-only)")
    st.caption("Every agent run, edit, approval, signature and rejection. The database refuses updates and deletes on this table.")
    df = q("SELECT id, ts, actor, role, action, object_id, content_hash, reason, model FROM audit_log ORDER BY id DESC")
    st.dataframe(df, hide_index=True, use_container_width=True)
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
    st.dataframe(q("SELECT report_id, page, raw_text, confidence FROM findings WHERE needs_review=1"), hide_index=True, use_container_width=True)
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
