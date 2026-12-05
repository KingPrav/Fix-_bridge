// Server only: approval status for pages and route handlers. Request-time data, never cached.
import type { SimParams } from "@/lib/sim/types";
import { latestStatuses } from "./store";
import { runFor, subjectHashes } from "./subjects";
import { planId, type ApprovalStatus, type SubjectType } from "./types";

/**
 * Statuses for many subjects of one type. A crew job with no decision of its own is approved through
 * the quarter plan when the plan's approval is current; its own approval, rejection or revocation wins.
 */
export async function statusesFor(type: SubjectType, ids: string[], params?: SimParams): Promise<Record<string, ApprovalStatus>> {
  if (!ids.length) return {};
  const out = latestStatuses(type, await subjectHashes(type, ids, params));
  if (type !== "job") return out;
  const plan = await planStatus(params);
  if (plan?.state !== "approved" || plan.stale) return out;
  for (const [id, st] of Object.entries(out)) {
    if (st.state === "pending") out[id] = { ...st, state: "approved", stale: false, latest: plan.latest, viaPlan: true };
  }
  return out;
}

export async function planStatus(params?: SimParams): Promise<ApprovalStatus | null> {
  const id = planId((await runFor(params)).params.quarterStart);
  return latestStatuses("plan", await subjectHashes("plan", [id], params))[id] ?? null;
}

export async function statusFor(type: SubjectType, id: string, params?: SimParams): Promise<ApprovalStatus | null> {
  return (await statusesFor(type, [id], params))[id] ?? null;
}
