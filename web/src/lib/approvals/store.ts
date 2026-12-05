// Append-only store of engineer approvals: web/.data/approvals.sqlite (override with APPROVALS_DB).
// The only data the app writes. Rows are only ever INSERTed; triggers refuse changes and
// deletions, and every row carries prev_hash + record_hash so tampering is detectable.
// Server only. No Next.js imports, so the tests can load it directly.
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { hashOf } from "./canonical";
import type { ApprovalRecord, ApprovalStatus, ChainCheck, Decision, SignatureMethod, SubjectType } from "./types";

export const GENESIS = "0".repeat(64);

export function approvalsPath(): string {
  return process.env.APPROVALS_DB ?? path.join(process.cwd(), ".data", "approvals.sqlite");
}

const g = globalThis as unknown as { __approvalsDb?: Map<string, DatabaseSync> };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('job','step','bridge-workflow','plan')),
  subject_id TEXT NOT NULL,
  subject_hash TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected','revoked')),
  ref_id INTEGER,
  signer_name TEXT NOT NULL,
  signer_title TEXT NOT NULL,
  pe_number TEXT,
  signer_email TEXT,
  comment TEXT NOT NULL,
  signature_svg TEXT NOT NULL,
  signature_method TEXT NOT NULL CHECK (signature_method IN ('typed','drawn')),
  intent_text TEXT NOT NULL,
  consent_given INTEGER NOT NULL,
  prev_hash TEXT NOT NULL,
  record_hash TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS approvals_subject ON approvals (subject_type, subject_id, id);
CREATE TRIGGER IF NOT EXISTS approvals_no_update BEFORE UPDATE ON approvals
  BEGIN SELECT RAISE(ABORT, 'approvals are append-only'); END;
CREATE TRIGGER IF NOT EXISTS approvals_no_delete BEFORE DELETE ON approvals
  BEGIN SELECT RAISE(ABORT, 'approvals are append-only'); END;
`;

function db(): DatabaseSync {
  const file = approvalsPath();
  g.__approvalsDb ??= new Map();
  let d = g.__approvalsDb.get(file);
  // The file was removed while the server ran (a reset): drop the stale handle and start a new file.
  if (d && !existsSync(file)) {
    d.close();
    g.__approvalsDb.delete(file);
    d = undefined;
  }
  if (!d) {
    mkdirSync(path.dirname(file), { recursive: true });
    d = new DatabaseSync(file);
    d.exec("PRAGMA busy_timeout = 3000;");
    d.exec(SCHEMA);
    g.__approvalsDb.set(file, d);
  }
  return d;
}

/** Close cached connections (tests swap APPROVALS_DB between files). */
export function closeApprovalsDb(): void {
  for (const d of g.__approvalsDb?.values() ?? []) d.close();
  g.__approvalsDb?.clear();
}

type Row = Record<string, unknown>;

function fromRow(r: Row): ApprovalRecord {
  return {
    id: Number(r.id),
    created_at: String(r.created_at),
    subject_type: r.subject_type as SubjectType,
    subject_id: String(r.subject_id),
    subject_hash: String(r.subject_hash),
    decision: r.decision as Decision,
    ref_id: r.ref_id == null ? null : Number(r.ref_id),
    signer_name: String(r.signer_name),
    signer_title: String(r.signer_title),
    pe_number: r.pe_number == null ? null : String(r.pe_number),
    signer_email: r.signer_email == null ? null : String(r.signer_email),
    comment: String(r.comment),
    signature_svg: String(r.signature_svg),
    signature_method: r.signature_method as SignatureMethod,
    intent_text: String(r.intent_text),
    consent_given: Number(r.consent_given) === 1,
    prev_hash: String(r.prev_hash),
    record_hash: String(r.record_hash),
  };
}

/** Hash of every field except id and record_hash itself; prev_hash is inside, which links the chain. */
export function recordHashOf(r: Omit<ApprovalRecord, "id" | "record_hash">): string {
  return hashOf({
    created_at: r.created_at,
    subject_type: r.subject_type,
    subject_id: r.subject_id,
    subject_hash: r.subject_hash,
    decision: r.decision,
    ref_id: r.ref_id,
    signer_name: r.signer_name,
    signer_title: r.signer_title,
    pe_number: r.pe_number,
    signer_email: r.signer_email,
    comment: r.comment,
    signature_svg: r.signature_svg,
    signature_method: r.signature_method,
    intent_text: r.intent_text,
    consent_given: r.consent_given,
    prev_hash: r.prev_hash,
  });
}

export interface DecisionInput {
  subjectType: SubjectType;
  subjectId: string;
  /** Computed on the server from the subject's current snapshot, never taken from the client. */
  subjectHash: string;
  decision: Decision;
  refId?: number | null;
  signerName: string;
  signerTitle: string;
  peNumber?: string | null;
  signerEmail?: string | null;
  comment?: string;
  signatureSvg?: string;
  signatureMethod: SignatureMethod;
  intentText: string;
  consentGiven: boolean;
}

export function recordDecision(input: DecisionInput): ApprovalRecord {
  if (!input.consentGiven) throw new Error("Consent to sign electronically is required");
  if (!input.signerName.trim()) throw new Error("Signer name is required");
  if (input.decision !== "approved" && !input.comment?.trim()) throw new Error("A comment is required to reject or revoke");
  if (input.signatureMethod === "drawn" && !input.signatureSvg) throw new Error("A drawn signature is empty");
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    if (input.decision === "revoked") {
      const ref = input.refId != null ? d.prepare("SELECT * FROM approvals WHERE id = ?").get(input.refId) : undefined;
      if (!ref || ref.subject_type !== input.subjectType || ref.subject_id !== input.subjectId || ref.decision !== "approved") {
        throw new Error("A revocation must point at an approval of the same subject");
      }
      const head = d.prepare("SELECT id FROM approvals WHERE subject_type = ? AND subject_id = ? ORDER BY id DESC LIMIT 1").get(input.subjectType, input.subjectId) as Row | undefined;
      if (Number(head?.id) !== input.refId) throw new Error("Only the subject's current approval can be revoked");
    }
    const last = d.prepare("SELECT record_hash FROM approvals ORDER BY id DESC LIMIT 1").get() as Row | undefined;
    const base: Omit<ApprovalRecord, "id" | "record_hash"> = {
      created_at: new Date().toISOString(),
      subject_type: input.subjectType,
      subject_id: input.subjectId,
      subject_hash: input.subjectHash,
      decision: input.decision,
      ref_id: input.decision === "revoked" ? (input.refId ?? null) : null,
      signer_name: input.signerName.trim(),
      signer_title: input.signerTitle.trim(),
      pe_number: input.peNumber?.trim() || null,
      signer_email: input.signerEmail?.trim() || null,
      comment: input.comment?.trim() ?? "",
      signature_svg: input.signatureMethod === "drawn" ? (input.signatureSvg ?? "") : "",
      signature_method: input.signatureMethod,
      intent_text: input.intentText,
      consent_given: true,
      prev_hash: last ? String(last.record_hash) : GENESIS,
    };
    const record_hash = recordHashOf(base);
    const res = d
      .prepare(
        `INSERT INTO approvals (created_at, subject_type, subject_id, subject_hash, decision, ref_id, signer_name, signer_title,
          pe_number, signer_email, comment, signature_svg, signature_method, intent_text, consent_given, prev_hash, record_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        base.created_at,
        base.subject_type,
        base.subject_id,
        base.subject_hash,
        base.decision,
        base.ref_id,
        base.signer_name,
        base.signer_title,
        base.pe_number,
        base.signer_email,
        base.comment,
        base.signature_svg,
        base.signature_method,
        base.intent_text,
        1,
        base.prev_hash,
        record_hash,
      );
    d.exec("COMMIT");
    return { ...base, id: Number(res.lastInsertRowid), record_hash };
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export function approvalsFor(subjectType: SubjectType, subjectId: string): ApprovalRecord[] {
  return (db().prepare("SELECT * FROM approvals WHERE subject_type = ? AND subject_id = ? ORDER BY id").all(subjectType, subjectId) as Row[]).map(fromRow);
}

export interface ApprovalFilter {
  subjectType?: SubjectType;
  decision?: Decision;
  q?: string;
}

export function allApprovals(f: ApprovalFilter = {}): ApprovalRecord[] {
  const where: string[] = [];
  const args: string[] = [];
  if (f.subjectType) {
    where.push("subject_type = ?");
    args.push(f.subjectType);
  }
  if (f.decision) {
    where.push("decision = ?");
    args.push(f.decision);
  }
  if (f.q?.trim()) {
    where.push("(subject_id LIKE ? OR signer_name LIKE ? OR comment LIKE ?)");
    const like = `%${f.q.trim()}%`;
    args.push(like, like, like);
  }
  const sql = `SELECT * FROM approvals ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC`;
  return (db().prepare(sql).all(...args) as Row[]).map(fromRow);
}

/** Status from a subject's records (oldest first): the last decision wins. */
export function statusFrom(records: ApprovalRecord[], currentHash: string): ApprovalStatus {
  const latest = records.at(-1) ?? null;
  if (!latest) return { state: "pending", stale: false, latest: null, currentHash };
  return { state: latest.decision, stale: latest.subject_hash !== currentHash, latest, currentHash };
}

export function latestStatus(subject: { type: SubjectType; id: string; currentHash: string }): ApprovalStatus {
  return statusFrom(approvalsFor(subject.type, subject.id), subject.currentHash);
}

/** Statuses for many subjects of one type in one query. */
export function latestStatuses(type: SubjectType, current: Map<string, string>): Record<string, ApprovalStatus> {
  const by = new Map<string, ApprovalRecord[]>();
  for (const r of (db().prepare("SELECT * FROM approvals WHERE subject_type = ? ORDER BY id").all(type) as Row[]).map(fromRow)) {
    if (!current.has(r.subject_id)) continue;
    (by.get(r.subject_id) ?? by.set(r.subject_id, []).get(r.subject_id)!).push(r);
  }
  const out: Record<string, ApprovalStatus> = {};
  for (const [id, hash] of current) out[id] = statusFrom(by.get(id) ?? [], hash);
  return out;
}

/** Walk the whole table: each row's hash must match its contents and link to the row before it. */
export function verifyChain(): ChainCheck {
  const rows = (db().prepare("SELECT * FROM approvals ORDER BY id").all() as Row[]).map(fromRow);
  let prev = GENESIS;
  for (const r of rows) {
    if (r.prev_hash !== prev) return { ok: false, count: rows.length, brokenAt: r.id, reason: "Link to the previous record does not match (a record was removed or reordered)", head: null };
    const { id: _id, record_hash, ...rest } = r;
    void _id;
    if (recordHashOf(rest) !== record_hash) return { ok: false, count: rows.length, brokenAt: r.id, reason: "Record contents do not match its hash (the record was changed)", head: null };
    prev = record_hash;
  }
  return { ok: true, count: rows.length, brokenAt: null, reason: null, head: rows.length ? prev : null };
}
