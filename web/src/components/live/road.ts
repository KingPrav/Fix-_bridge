// Finds the road the bridge carries in the basemap's own vector tiles (OpenStreetMap data
// served by OpenFreeMap), so the scene has a real alignment even without TomTom routing.
// Nothing here is invented: if no road is found near the NBI point, we return null.
import type { Map as MlMap } from "maplibre-gl";
import type { LngLat } from "@/lib/traffic/types";
import { add, bearingVec, closestOnSegment, dot, len, localFrame, scale, sub, vecBearing, type V2 } from "./geo";

const ROAD_CLASSES = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "minor",
  "service",
  "busway",
]);

interface Seg {
  a: V2;
  b: V2;
  bridge: boolean;
  cls: string;
}

export interface RoadAxis {
  /** Bridge centre snapped onto the OSM road. */
  center: LngLat;
  /** Roadway bearing at the bridge, degrees from north. */
  bearing: number;
  /** Centreline, ordered along `bearing`, in LngLat. */
  path: LngLat[];
  /** Index-free distance (m) of `center` along `path`. */
  centerS: number;
  roadClass: string;
}

function segmentsNear(map: MlMap, origin: LngLat, radius: number) {
  const f = localFrame(origin);
  const segs: Seg[] = [];
  let feats: ReturnType<MlMap["querySourceFeatures"]> = [];
  try {
    feats = map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation" });
  } catch {
    return { segs, f };
  }
  for (const ft of feats) {
    const p = ft.properties ?? {};
    const cls = String(p.class ?? "");
    if (!ROAD_CLASSES.has(cls)) continue;
    const g = ft.geometry;
    const lines =
      g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const line of lines) {
      for (let i = 0; i < line.length - 1; i++) {
        const a = f.toLocal(line[i] as LngLat);
        const b = f.toLocal(line[i + 1] as LngLat);
        if (Math.min(len(a), len(b)) > radius) continue;
        segs.push({ a, b, bridge: p.brunnel === "bridge", cls });
      }
    }
  }
  return { segs, f };
}

/** Walk along the road from `start` in direction `dir`, re-snapping every step. */
function walk(segs: Seg[], start: V2, dir: V2, cls: string, reach: number): V2[] {
  const out: V2[] = [];
  let p = start;
  let h = dir;
  const step = 8;
  for (let d = 0; d < reach; d += step) {
    const guess = add(p, scale(h, step));
    let best: { q: V2; dir: V2; d: number } | null = null;
    for (const s of segs) {
      const sd = sub(s.b, s.a);
      const l = len(sd);
      if (l < 0.5) continue;
      let u: V2 = scale(sd, 1 / l);
      if (dot(u, h) < 0) u = scale(u, -1);
      if (dot(u, h) < Math.cos((40 * Math.PI) / 180)) continue;
      const c = closestOnSegment(guess, s.a, s.b);
      const penalty = s.cls === cls ? 0 : 6;
      if (c.d + penalty < 14 && (!best || c.d + penalty < best.d)) best = { q: c.q, dir: u, d: c.d + penalty };
    }
    if (!best) break;
    // Smooth the heading so tile seams don't kink the line.
    const nh = add(scale(h, 0.4), scale(best.dir, 0.6));
    h = scale(nh, 1 / (len(nh) || 1));
    p = best.q;
    out.push(p);
  }
  return out;
}

/**
 * Locate the carried road near the NBI point. Prefers OSM segments tagged as bridges.
 * `bearingHint` (from the API, if any) breaks ties between crossing roads.
 */
export function findRoadAxis(map: MlMap, nbiCenter: LngLat, bearingHint: number | null, reach = 650): RoadAxis | null {
  const { segs, f } = segmentsNear(map, nbiCenter, reach + 200);
  if (!segs.length) return null;
  const o: V2 = [0, 0];
  const hint = bearingHint != null ? bearingVec(bearingHint) : null;
  let best: { seg: Seg; q: V2; score: number } | null = null;
  for (const s of segs) {
    const c = closestOnSegment(o, s.a, s.b);
    if (c.d > (s.bridge ? 140 : 70)) continue;
    let score = c.d - (s.bridge ? 60 : 0);
    if (hint) {
      const sd = sub(s.b, s.a);
      const align = Math.abs(dot(sd, hint)) / (len(sd) || 1);
      score -= align * 30;
    }
    if (!best || score < best.score) best = { seg: s, q: c.q, score };
  }
  if (!best) return null;
  const sd = sub(best.seg.b, best.seg.a);
  let u: V2 = scale(sd, 1 / (len(sd) || 1));
  if (hint && dot(u, hint) < 0) u = scale(u, -1);
  const fwd = walk(segs, best.q, u, best.seg.cls, reach);
  const back = walk(segs, best.q, scale(u, -1), best.seg.cls, reach);
  const pts: V2[] = [...back.reverse(), best.q, ...fwd];
  if (pts.length < 3) return null;
  return {
    center: f.toLngLat(best.q),
    bearing: vecBearing(u),
    path: pts.map((p) => f.toLngLat(p)),
    centerS: back.reduce((acc, p, i, arr) => acc + (i ? len(sub(p, arr[i - 1])) : 0), 0) +
      (back.length ? len(sub(best.q, back[back.length - 1])) : 0),
    roadClass: best.seg.cls,
  };
}
