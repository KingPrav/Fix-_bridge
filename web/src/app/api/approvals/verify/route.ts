// Chain integrity of the approvals file: every row's hash and its link to the row before.
import { connection } from "next/server";
import { verifyChain } from "@/lib/approvals/store";

export async function GET(): Promise<Response> {
  await connection();
  return Response.json(verifyChain(), { headers: { "Cache-Control": "no-store" } });
}
