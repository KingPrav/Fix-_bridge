// What the engineer is about to sign: the server's snapshot of the subject, its hash, and its records.
// { subjectType, subjectId, params? } -> { snapshot, hash, records, status }
import type { NextRequest } from "next/server";
import { z } from "zod";
import { MAX_BODY_BYTES, simParamsSchema } from "@/lib/approvals/schema";
import { hashOf } from "@/lib/approvals/canonical";
import { statusFor } from "@/lib/approvals/server";
import { approvalsFor } from "@/lib/approvals/store";
import { snapshotFor } from "@/lib/approvals/subjects";
import { SUBJECT_TYPES } from "@/lib/approvals/types";

const body = z.strictObject({
  subjectType: z.enum(SUBJECT_TYPES),
  subjectId: z.string().trim().min(1).max(160),
  params: simParamsSchema.optional(),
});

export async function POST(req: NextRequest): Promise<Response> {
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return Response.json({ error: "Request too large" }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const p = body.safeParse(json);
  if (!p.success) return Response.json({ error: z.prettifyError(p.error) }, { status: 400 });
  const snapshot = await snapshotFor(p.data.subjectType, p.data.subjectId, p.data.params);
  if (!snapshot) return Response.json({ error: "Unknown subject" }, { status: 404 });
  const hash = hashOf(snapshot);
  const records = approvalsFor(p.data.subjectType, p.data.subjectId);
  const status = await statusFor(p.data.subjectType, p.data.subjectId, p.data.params);
  return Response.json({ snapshot, hash, records, status }, { headers: { "Cache-Control": "no-store" } });
}
