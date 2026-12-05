import { z } from "zod";
import { buildScenario } from "@/lib/traffic/service";

const Query = z.object({
  id: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9]+$/),
  closure: z.enum(["none", "shoulder", "one-lane", "half-width", "full"]).default("one-lane"),
  day: z.enum(["weekday", "saturday", "sunday"]).default("weekday"),
});

export async function GET(req: Request): Promise<Response> {
  const sp = new URL(req.url).searchParams;
  const parsed = Query.safeParse({
    id: sp.get("id") ?? undefined,
    closure: sp.get("closure") ?? undefined,
    day: sp.get("day") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json({ error: "Invalid query", issues: z.flattenError(parsed.error).fieldErrors }, { status: 400 });
  }
  const { id, closure, day } = parsed.data;
  const result = await buildScenario(id, closure, day);
  if (!result) return Response.json({ error: "Bridge not found" }, { status: 404 });
  return Response.json(result, { headers: { "Cache-Control": "private, max-age=60" } });
}
