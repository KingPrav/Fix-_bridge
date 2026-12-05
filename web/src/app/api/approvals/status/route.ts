// Bulk status for the client board: { subjectType, ids, params? } -> { [id]: ApprovalStatus }.
// params lets a browser re-run ask about its own snapshot (a re-run hashes differently).
import type { NextRequest } from "next/server";
import { z } from "zod";
import { MAX_BODY_BYTES, statusBodySchema } from "@/lib/approvals/schema";
import { statusesFor } from "@/lib/approvals/server";

export async function POST(req: NextRequest): Promise<Response> {
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > 4 * MAX_BODY_BYTES) return Response.json({ error: "Request too large" }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const p = statusBodySchema.safeParse(json);
  if (!p.success) return Response.json({ error: z.prettifyError(p.error) }, { status: 400 });
  return Response.json(await statusesFor(p.data.subjectType, p.data.ids, p.data.params), { headers: { "Cache-Control": "no-store" } });
}
