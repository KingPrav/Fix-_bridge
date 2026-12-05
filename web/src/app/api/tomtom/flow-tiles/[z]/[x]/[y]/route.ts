import { z } from "zod";
import { flowTile, tomtomKey, TomTomError } from "@/lib/traffic/tomtom";

// Proxies TomTom traffic flow raster tiles (relative0, 256 px) so the key stays on the server.
// Only plain decimal z/x/y, only tiles that touch Massachusetts (with margin): the route cannot be
// steered to another TomTom endpoint and cannot be used to spend the quota on the rest of the world.
const int = z.string().regex(/^\d{1,8}$/).transform(Number);
const Params = z
  .object({
    z: int.pipe(z.number().max(22)),
    x: int,
    y: z.string().regex(/^\d{1,8}(\.png)?$/).transform((s) => Number(s.replace(".png", ""))),
  })
  .refine((p) => p.x < 2 ** p.z && p.y < 2 ** p.z, "Tile out of range")
  .refine((p) => touchesServiceArea(p.z, p.x, p.y), "Tile outside service area");

// Massachusetts plus ~1 degree margin, [west, south, east, north].
const AREA = [-74.6, 40.4, -68.9, 43.9];

function tileLon(x: number, zoom: number): number {
  return (x / 2 ** zoom) * 360 - 180;
}
function tileLat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}
function touchesServiceArea(zoom: number, x: number, y: number): boolean {
  const west = tileLon(x, zoom), east = tileLon(x + 1, zoom);
  const north = tileLat(y, zoom), south = tileLat(y + 1, zoom);
  return east >= AREA[0] && west <= AREA[2] && north >= AREA[1] && south <= AREA[3];
}

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(_req: Request, ctx: RouteContext<"/api/tomtom/flow-tiles/[z]/[x]/[y]">): Promise<Response> {
  const parsed = Params.safeParse(await ctx.params);
  if (!parsed.success) return new Response("Invalid tile", { status: 400, headers: NO_STORE });
  if (!tomtomKey()) return new Response(null, { status: 204, headers: NO_STORE });
  const { z: zoom, x, y } = parsed.data;
  try {
    const png = await flowTile(zoom, x, y);
    return new Response(png, {
      headers: {
        "Content-Type": "image/png",
        // Traffic changes minute to minute; keep browser caching short.
        "Cache-Control": "public, max-age=60",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    // TomTomError messages never contain the key (see tomtom.ts).
    const msg = e instanceof TomTomError ? e.message : "TomTom error";
    return new Response(msg, { status: 502, headers: NO_STORE });
  }
}
