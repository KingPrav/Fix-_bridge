// Engineer approvals (the only data the app writes; append-only, hash-chained).
// POST records a decision; the subject hash is recomputed here from the ids, never taken from the client.
// GET ?subjectType=&subjectId= lists a subject's records with its current status.
import type { NextRequest } from "next/server";
import { z } from "zod";
import { MAX_BODY_BYTES, decisionBodySchema } from "@/lib/approvals/schema";
import { statusFor } from "@/lib/approvals/server";
import { approvalsFor, recordDecision } from "@/lib/approvals/store";
import { subjectHash } from "@/lib/approvals/subjects";
import { SUBJECT_TYPES, intentText } from "@/lib/approvals/types";

const bad = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: NextRequest): Promise<Response> {
  if (!req.headers.get("content-type")?.includes("application/json")) return bad("Send JSON", 415);
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return bad("Request too large", 413);
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return bad("Request too large", 413);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return bad("Invalid JSON");
  }
  const parsed = decisionBodySchema.safeParse(json);
  if (!parsed.success) return bad(z.prettifyError(parsed.error));
  const b = parsed.data;
  const hash = await subjectHash(b.subjectType, b.subjectId, b.params);
  if (!hash) return bad("Unknown subject", 404);
  try {
    const record = recordDecision({
      subjectType: b.subjectType,
      subjectId: b.subjectId,
      subjectHash: hash,
      decision: b.decision,
      refId: b.refId ?? null,
      signerName: b.signerName,
      signerTitle: b.signerTitle,
      peNumber: b.peNumber,
      signerEmail: b.signerEmail,
      comment: b.comment,
      signatureMethod: b.signatureMethod,
      signatureSvg: b.signatureSvg,
      // The attestation is rebuilt on the server from the same wording the dialog shows.
      intentText: intentText(b.signerName, b.decision),
      consentGiven: b.consentGiven,
    });
    return Response.json({ record, status: await statusFor(b.subjectType, b.subjectId, b.params) }, { status: 201 });
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Could not record the decision", 409);
  }
}

const query = z.object({ subjectType: z.enum(SUBJECT_TYPES), subjectId: z.string().trim().min(1).max(160) });

export async function GET(req: NextRequest): Promise<Response> {
  const q = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return bad(z.prettifyError(q.error));
  const hash = await subjectHash(q.data.subjectType, q.data.subjectId);
  const records = approvalsFor(q.data.subjectType, q.data.subjectId);
  return Response.json({ records, status: hash ? await statusFor(q.data.subjectType, q.data.subjectId) : null }, { headers: { "Cache-Control": "no-store" } });
}
