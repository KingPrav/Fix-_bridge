"""Ask Grok about the queue. Grok only gets read-only tools over the agent's own tables, so every answer
traces back to a flag, finding or report page. It cannot approve, sign, edit or assign anything.
"""
from __future__ import annotations

import json

from agent.actions import crews as crewlib
from agent.common import db, grok

MAX_ROUNDS = 6

SYSTEM = """You help MassDOT bridge engineers work through inspection findings.
Rules:
- Answer only from tool results. If the tools do not have it, say "not in the data".
- Cite your evidence: bridge (BR.DEPT + BIN), rule id and handbook section for flags, report file and page for findings.
- You cannot approve, sign, edit, reject or assign anything. Engineers do that in the app. Never say something was done.
- Inspection findings are SIMULATED hackathon data; bridge identities and inventory (NBI) data are real. Say so if asked.
- Be short and plain. Lists over paragraphs. No speculation about structural safety beyond what the findings say."""

TOOLS = [
    {"type": "function", "function": {
        "name": "get_queue", "description": "Risk-ranked bridges with open flags, highest risk first.",
        "parameters": {"type": "object", "properties": {
            "limit": {"type": "integer", "description": "How many, default 10"},
            "town": {"type": "string", "description": "Optional town filter"}}}}},
    {"type": "function", "function": {
        "name": "get_bridge", "description": "Everything about one bridge: inventory, why it ranks, flags, latest ratings, findings, drafts.",
        "parameters": {"type": "object", "properties": {
            "bridge": {"type": "string", "description": "BR.DEPT like A-13-001, 9-char key like A130010KB, or town name"}},
            "required": ["bridge"]}}},
    {"type": "function", "function": {
        "name": "get_overdue_critical", "description": "Critical deficiencies past the 1-month follow-up (BIH 4.7.3).",
        "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {
        "name": "get_crew_backlog", "description": "A maintenance crew's queue, hours, booked-through date. Omit crew for all crews.",
        "parameters": {"type": "object", "properties": {"crew": {"type": "string", "description": "e.g. D1-BRG1"}}}}},
    {"type": "function", "function": {
        "name": "search_findings", "description": "Search current deficiency findings by words, optionally by severity.",
        "parameters": {"type": "object", "properties": {
            "text": {"type": "string"},
            "severity": {"type": "string", "enum": ["Critical", "Severe", "Moderate", "Minor"]}},
            "required": ["text"]}}},
]


def _resolve(con, s: str):
    s = s.strip()
    k = s.replace("-", "").replace(" ", "").upper()
    if len(k) == 9 and con.execute("SELECT 1 FROM priorities WHERE bridge_key=?", (k,)).fetchone():
        return [k]
    rows = con.execute("SELECT bridge_key FROM priorities WHERE bridge_key LIKE ? ORDER BY rank", (k[:6] + "%",)).fetchall()
    if rows and len(k) >= 6:
        return [r[0] for r in rows]
    rows = con.execute("SELECT p.bridge_key FROM priorities p JOIN src.derived_bridges b "
                       "ON substr(b.STRUCTURE_NUMBER_008,1,9)=p.bridge_key WHERE upper(b.TOWN)=? ORDER BY p.rank",
                       (s.upper(),)).fetchall()
    return [r[0] for r in rows]


def get_queue(con, limit=10, town=None):
    sql = ("SELECT p.rank, p.bridge_key, b.TOWN, p.score, p.reasons_json, "
           "(SELECT COUNT(*) FROM flags f WHERE f.bridge_key=p.bridge_key AND f.status='open') AS flags "
           "FROM priorities p JOIN src.derived_bridges b ON substr(b.STRUCTURE_NUMBER_008,1,9)=p.bridge_key ")
    args = []
    if town:
        sql += "WHERE upper(b.TOWN)=? "
        args.append(town.upper())
    sql += "ORDER BY p.rank LIMIT ?"
    args.append(int(limit or 10))
    return [{"rank": r["rank"], "bridge": r["bridge_key"], "town": r["TOWN"], "score": round(r["score"]),
             "open_flags": r["flags"], "top_reasons": [x["why"] for x in json.loads(r["reasons_json"])[:3]]}
            for r in con.execute(sql, args)]


def get_bridge(con, bridge):
    keys = _resolve(con, bridge)
    if not keys:
        return {"error": f"No bridge matches '{bridge}'."}
    if len(keys) > 1:
        return {"matches": keys[:15], "note": "Several bridges match; ask about one."}
    k = keys[0]
    b = con.execute("SELECT * FROM src.derived_bridges WHERE substr(STRUCTURE_NUMBER_008,1,9)=?", (k,)).fetchone()
    p = con.execute("SELECT * FROM priorities WHERE bridge_key=?", (k,)).fetchone()
    rep = con.execute("SELECT * FROM reports WHERE bridge_key=? AND is_prior=0 ORDER BY insp_date DESC LIMIT 1", (k,)).fetchone()
    out = {
        "bridge": k, "town": b["TOWN"], "carries": " ".join(b["FACILITY_CARRIED_007"].split()),
        "crosses": " ".join(b["FEATURES_DESC_006A"].split()), "year_built": b["YEAR_BUILT_027"], "adt": b["ADT_029"],
        "scour_113": b["SCOUR_CRITICAL_113"], "rank": p["rank"], "why_ranked": json.loads(p["reasons_json"]),
        "flags": [dict(r) for r in con.execute(
            "SELECT rule_id, rule_cite, severity, message, report_id FROM flags WHERE bridge_key=? AND status='open'", (k,))],
        "drafts": [dict(r) for r in con.execute(
            "SELECT draft_id, type, status, required_role FROM drafts WHERE bridge_key=?", (k,))],
    }
    if rep:
        out["latest_report"] = {"file": rep["report_id"], "type": rep["insp_type"], "date": rep["insp_date"],
                                "source": rep["source_label"]}
        out["ratings"] = {r["item"]: r["rating"] for r in con.execute(
            "SELECT item, rating FROM findings WHERE report_id=? AND kind='rating'", (rep["report_id"],))}
        out["findings"] = [dict(r) for r in con.execute(
            "SELECT page, element, description, qty, unit, severity_raw AS severity, urgency_raw AS urgency "
            "FROM findings WHERE report_id=? AND kind='deficiency'", (rep["report_id"],))]
    return out


def get_overdue_critical(con):
    rows = []
    for d in con.execute("SELECT * FROM drafts WHERE type='critical_deficiency_form'"):
        j = json.loads(d["content_json"])
        rows.append({"bridge": f"{j['bdept']} {j['bin']}", "town": j["town"], "finding": j["summary"],
                     "reported": j["reported_on"], "follow_up_due": j["follow_up_due"],
                     "days_overdue": j["overdue_days"], "form_status": d["status"]})
    return sorted(rows, key=lambda r: -(r["days_overdue"] or 0))


def get_crew_backlog(con, crew=None):
    crews = [crew] if crew else [r[0] for r in con.execute("SELECT CREW FROM src.simulated_crews_calendar")]
    out = []
    for cr in crews:
        b = crewlib.backlog(con, cr)
        b.pop("queue")
        if not b["in_calendar"]:
            b["note"] = "Not in the crew calendar; do not assign."
        out.append(b)
    return out


def search_findings(con, text, severity=None):
    sql = ("SELECT f.bridge_key, f.report_id, f.page, f.element, f.description, f.severity_raw AS severity, "
           "f.urgency_raw AS urgency FROM findings f JOIN reports r USING(report_id) "
           "WHERE r.is_prior=0 AND f.kind='deficiency' AND (f.description LIKE ? OR f.element LIKE ?)")
    args = [f"%{text}%", f"%{text}%"]
    if severity:
        sql += " AND f.severity_raw=?"
        args.append(severity)
    return [dict(r) for r in con.execute(sql + " LIMIT 40", args)]


FUNCS = {"get_queue": get_queue, "get_bridge": get_bridge, "get_overdue_critical": get_overdue_critical,
         "get_crew_backlog": get_crew_backlog, "search_findings": search_findings}


def ask(con, history: list[dict], question: str, actor: str, role: str):
    """Run one question through Grok with the read-only tools. Returns (answer, tool_calls)."""
    model = grok.model("text")
    cl = grok.client()
    msgs = [{"role": "system", "content": SYSTEM}, *history, {"role": "user", "content": question}]
    trace = []
    for _ in range(MAX_ROUNDS):
        r = cl.chat.completions.create(model=model, messages=msgs, tools=TOOLS, temperature=0)
        m = r.choices[0].message
        if not m.tool_calls:
            answer = m.content or ""
            break
        msgs.append({"role": "assistant", "content": m.content or "",
                     "tool_calls": [tc.model_dump() for tc in m.tool_calls]})
        for tc in m.tool_calls:
            args = json.loads(tc.function.arguments or "{}")
            fn = FUNCS.get(tc.function.name)
            result = fn(con, **args) if fn else {"error": "unknown tool"}
            trace.append({"tool": tc.function.name, "args": args})
            msgs.append({"role": "tool", "tool_call_id": tc.id, "content": json.dumps(result, default=str)[:30000]})
    else:
        answer = "Stopped after too many lookups. Ask a narrower question."
    db.audit(con, actor, role, "asked_grok", "chat", content={"question": question, "answer": answer},
             model=model, detail={"tools": trace})
    con.commit()
    return answer, trace
