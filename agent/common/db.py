"""Paths, database connections and small shared helpers."""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("BRIDGES_DATA_DIR", ROOT / "data" / "bridges"))
SOURCE_DB = DATA_DIR / "bridges.sqlite"
AGENT_DB = Path(os.environ.get("AGENT_DB", ROOT / "agent.db"))
SCHEMA = Path(__file__).with_name("schema.sql")

# "Today" for deadline math. Override with AGENT_TODAY=YYYY-MM-DD for demos.
# Reports the rules treat as current findings: regex-parsed simulated reports and Grok-read real town reports.
CURRENT_SQL = "extract_method IN ('regex', 'grok_text')"
TODAY = date.fromisoformat(os.environ["AGENT_TODAY"]) if os.environ.get("AGENT_TODAY") else date.today()


def source() -> sqlite3.Connection:
    """Read-only connection to the hackathon database. Never written to."""
    if not SOURCE_DB.exists():
        raise SystemExit(f"Source database not found at {SOURCE_DB}. See README: put the Grokathon data in data/bridges/.")
    con = sqlite3.connect(f"file:{SOURCE_DB}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


def agent() -> sqlite3.Connection:
    """Connection to agent.db with the contract schema applied and the source attached read-only as `src`."""
    # uri=True so the ATTACH below honours mode=ro on the source database.
    con = sqlite3.connect(f"file:{AGENT_DB}", uri=True, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(SCHEMA.read_text())
    con.execute("ATTACH DATABASE ? AS src", (f"file:{SOURCE_DB}?mode=ro",))
    return con


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def canonical(obj) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256(obj) -> str:
    data = obj if isinstance(obj, str) else canonical(obj)
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def audit(con, actor, role, action, object_id, content=None, reason=None, model=None, detail=None):
    con.execute(
        "INSERT INTO audit_log (ts, actor, role, action, object_id, content_hash, reason, model, detail_json) "
        "VALUES (?,?,?,?,?,?,?,?,?)",
        (now(), actor, role, action, object_id,
         sha256(content) if content is not None else None,
         reason, model, canonical(detail) if detail is not None else None),
    )


def bridge_key(bdept: str, bin_: str) -> str:
    return bdept.replace("-", "") + bin_


def rating_int(v):
    """NBI ratings are text '0'-'9' or 'N'. Returns int or None."""
    return int(v) if v is not None and str(v).strip().isdigit() else None
