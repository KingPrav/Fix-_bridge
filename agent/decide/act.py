"""What happens when an engineer signs, changes or rejects a decision. Called only from the app."""
from __future__ import annotations

import json

from agent.common import db
from agent.decide import engine

SCOPE = ("I reviewed this decision, its consequences and the evidence behind it. Signing approves the work, crews, "
         "dates and traffic plan shown. It does not certify the field inspection.")


def sign(con, decision_id, actor, role):
    row = con.execute("SELECT * FROM decisions WHERE decision_id=?", (decision_id,)).fetchone()
    d = json.loads(row["content_json"])
    db.audit(con, actor, role, "signed_decision", decision_id, content=d, detail={"scope": SCOPE, "headline": d["headline"]})
    for p in d["phases"]:
        for j in p["jobs"]:
            aid = f"WO-NEW-{d['bdept']}-{db.sha256(j['draft_id'])[:6].upper()}"
            con.execute(
                "INSERT OR REPLACE INTO assignments (assignment_id, draft_id, bridge_key, crew, work_type, description, "
                "est_hours, planned_start, planned_end, priority, status, created_by, created_role, created_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (aid, j["draft_id"], d["bridge"], p["crew"], j["work"], j["description"], j["hours"], p["start"], p["end"],
                 "Emergency" if j["critical"] else "Repair", "assigned", actor, role, db.now()))
            if j["status"] == "draft":
                con.execute("UPDATE drafts SET status='approved' WHERE draft_id=?", (j["draft_id"],))
                db.audit(con, actor, role, "approved_via_decision", j["draft_id"], detail={"decision": decision_id})
    con.execute("UPDATE decisions SET status='signed' WHERE decision_id=?", (decision_id,))
    con.commit()
    engine.run(verbose=False)  # re-plan everything else around the crews this decision just took


def override(con, decision_id, option, reason, actor, role):
    row = con.execute("SELECT * FROM decisions WHERE decision_id=?", (decision_id,)).fetchone()
    db.audit(con, actor, role, "changed_decision", decision_id, reason=reason, detail={"forced_option": option})
    con.commit()
    engine.run(verbose=False, overrides={row["bridge_key"]: option})


def reject(con, decision_id, reason, actor, role):
    row = con.execute("SELECT * FROM decisions WHERE decision_id=?", (decision_id,)).fetchone()
    db.audit(con, actor, role, "rejected_decision", decision_id, content=json.loads(row["content_json"]), reason=reason)
    con.execute("UPDATE decisions SET status='rejected' WHERE decision_id=?", (decision_id,))
    con.commit()
