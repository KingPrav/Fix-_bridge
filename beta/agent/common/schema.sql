-- Shared contract for every stage. Each stage writes only its own tables.
-- ingest: reports, findings | rules: flags, priorities | actions: drafts | app: drafts.status
-- audit_log: insert only, for everyone. Never UPDATE or DELETE it.

CREATE TABLE IF NOT EXISTS reports (
  report_id TEXT PRIMARY KEY,          -- PDF file name
  bdept TEXT, bin TEXT, bridge_key TEXT,  -- bridge_key = bdept without dashes + BIN (9 chars)
  town TEXT, insp_type TEXT, insp_date TEXT,
  file_path TEXT, source_label TEXT,   -- SIMULATED or PUBLIC
  is_prior INTEGER DEFAULT 0,
  extract_method TEXT,                 -- regex | grok_vision
  extract_confidence REAL,
  owner_text TEXT, adt INTEGER, status_041 TEXT, scour_113 TEXT,
  team_leader TEXT, recommendations TEXT
);

CREATE TABLE IF NOT EXISTS findings (
  finding_id TEXT PRIMARY KEY,         -- report_id#kind#n
  report_id TEXT, bridge_key TEXT,
  kind TEXT,                           -- rating | deficiency
  item TEXT,                           -- 58..62 for ratings, component (DECK/SUPER/SUB/CHANNEL/CULVERT) for deficiencies
  element TEXT, description TEXT, rating TEXT,
  qty REAL, unit TEXT,
  severity_raw TEXT, urgency_raw TEXT,
  deficiency_code TEXT, urgency_code TEXT,  -- MassDOT BIH 4.6.4 codes: M/S/C-S/C-H and P/A/I
  page INTEGER, confidence REAL, needs_review INTEGER DEFAULT 0, raw_text TEXT
);

CREATE TABLE IF NOT EXISTS flags (
  flag_id TEXT PRIMARY KEY,
  bridge_key TEXT, report_id TEXT, finding_id TEXT,
  rule_id TEXT, rule_cite TEXT, message TEXT,
  severity TEXT,                       -- critical | high | medium
  evidence_json TEXT, status TEXT DEFAULT 'open', created_at TEXT
);

CREATE TABLE IF NOT EXISTS priorities (
  bridge_key TEXT PRIMARY KEY, score REAL, rank INTEGER,
  reasons_json TEXT, computed_at TEXT
);

CREATE TABLE IF NOT EXISTS drafts (
  draft_id TEXT PRIMARY KEY,
  bridge_key TEXT, flag_ids TEXT, type TEXT,
  content_json TEXT,
  approval_level TEXT,                 -- none | quick_confirm | formal_signature
  required_role TEXT,
  status TEXT DEFAULT 'draft',         -- draft | approved | signed | rejected
  created_at TEXT
);

-- New work orders created when an engineer approves a work-order draft and picks a crew (written by the app).
CREATE TABLE IF NOT EXISTS assignments (
  assignment_id TEXT PRIMARY KEY, draft_id TEXT, bridge_key TEXT, crew TEXT,
  work_type TEXT, description TEXT, est_hours REAL,
  planned_start TEXT, planned_end TEXT, priority TEXT,
  status TEXT DEFAULT 'assigned', created_by TEXT, created_role TEXT, created_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT, actor TEXT, role TEXT, action TEXT, object_id TEXT,
  content_hash TEXT, reason TEXT, model TEXT, detail_json TEXT
);

CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

-- One decision per bridge (written by agent/decide/engine.py; status changed by the app).
CREATE TABLE IF NOT EXISTS decisions (
  decision_id TEXT PRIMARY KEY, bridge_key TEXT, content_json TEXT,
  status TEXT DEFAULT 'proposed',      -- proposed | override | signed | rejected | summary
  created_at TEXT
);
