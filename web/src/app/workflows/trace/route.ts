// Decision trace of one job in the default dispatch run (Simulated): /workflows/trace?job=<id>.
import type { NextRequest } from "next/server";
import { getJobDetail } from "@/lib/workflows/dispatch";

export async function GET(req: NextRequest): Promise<Response> {
  const id = req.nextUrl.searchParams.get("job")?.slice(0, 120) ?? "";
  const d = id ? await getJobDetail(id) : null;
  if (!d) return Response.json({ error: "Unknown job" }, { status: 404 });
  return Response.json(d);
}
