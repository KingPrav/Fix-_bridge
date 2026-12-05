// Engineer approvals: shared types and wording. Safe to import from client components.

export const SUBJECT_TYPES = ["job", "step", "bridge-workflow", "plan"] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

export const DECISIONS = ["approved", "rejected", "revoked"] as const;
export type Decision = (typeof DECISIONS)[number];

export type SignatureMethod = "typed" | "drawn";

/** One row of the append-only approvals table. */
export interface ApprovalRecord {
  id: number;
  created_at: string;
  subject_type: SubjectType;
  subject_id: string;
  subject_hash: string;
  decision: Decision;
  ref_id: number | null; // the record a revocation withdraws
  signer_name: string;
  signer_title: string;
  pe_number: string | null;
  signer_email: string | null;
  comment: string;
  signature_svg: string; // SVG path data in a 400 x 120 box; empty when typed
  signature_method: SignatureMethod;
  intent_text: string;
  consent_given: boolean;
  prev_hash: string;
  record_hash: string;
}

export type ApprovalState = "pending" | "approved" | "rejected" | "revoked";

export interface ApprovalStatus {
  state: ApprovalState;
  /** The stored subject hash no longer matches the current snapshot (the plan changed since the decision). */
  stale: boolean;
  latest: ApprovalRecord | null;
  currentHash: string;
  /** A crew job with no decision of its own, covered by the engineer's approval of the whole quarter plan. */
  viaPlan?: boolean;
}

export interface ChainCheck {
  ok: boolean;
  count: number;
  /** First record id whose hash or link does not match. */
  brokenAt: number | null;
  reason: string | null;
  head: string | null;
}

/** Signature pad box; drawn signatures are path data in these units. */
export const SIG_W = 400;
export const SIG_H = 120;

export const SUBJECT_LABEL: Record<SubjectType, string> = {
  job: "Crew job",
  step: "Safety step",
  "bridge-workflow": "Bridge workflow",
  plan: "Quarter plan",
};

export const DECISION_LABEL: Record<Decision, string> = {
  approved: "Approved",
  rejected: "Rejected",
  revoked: "Revoked",
};

export function intentText(name: string, decision: Decision): string {
  const who = name.trim() || "<name>";
  const verb = decision === "approved" ? "approve this work" : decision === "rejected" ? "reject this work" : "revoke my earlier approval of this work";
  return `I, ${who}, ${verb} as the responsible engineer. I intend this electronic signature to be my signature on this record.`;
}

export const CONSENT_TEXT = "I agree to sign this record electronically.";

export const PROTOTYPE_NOTE = "Prototype: identity is not verified (no login). Records are hash-chained and append-only.";

/** Steps that need an engineer's signature before anyone acts: closures, postings, critical findings, special inspections. */
export function stepNeedsSignature(s: { id: string; stage: string }): boolean {
  return s.stage === "safety" || s.id.startsWith("traffic-");
}

/** Crew jobs on the safety stream or that close lanes need a signature, not just an approval. */
export function jobNeedsSignature(j: { stream: string; closure: string }): boolean {
  return j.stream === "safety" || j.closure !== "none";
}

export const stepSubjectId = (bridgeId: string, stepId: string) => `${bridgeId}::${stepId}`;
export function splitStepId(id: string): [string, string] {
  const i = id.lastIndexOf("::");
  return i < 0 ? ["", ""] : [id.slice(0, i), id.slice(i + 2)];
}

/** The quarter plan is one subject per quarter; re-runs of it hash differently. */
export const planId = (quarterStart: string) => `Q-${quarterStart}`;

// Dates are shown in Massachusetts time so the server and the browser render the same text.
const TZ = "America/New_York";
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ, timeZoneName: "short" });
