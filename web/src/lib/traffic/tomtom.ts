// TomTom client. Server only: the key is read from process.env.TOMTOM_API_KEY and
// never logged, returned or put in an error message.
// Cache: in-memory, a few minutes, so a page refresh does not re-spend quota.
import type { LiveFlow, LngLat, Route } from "./types";

const BASE = "https://api.tomtom.com";
const TIMEOUT_MS = 5000;
const TTL_MS = 5 * 60 * 1000;

export function tomtomKey(): string | null {
  const k = process.env.TOMTOM_API_KEY?.trim();
  return k ? k : null;
}

export class TomTomError extends Error {}

const g = globalThis as unknown as { __tomtomCache?: Map<string, { at: number; value: unknown }> };
const cache = (g.__tomtomCache ??= new Map());

async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) {
    for (const [k, v] of cache) if (Date.now() - v.at >= TTL_MS) cache.delete(k);
  }
  return value;
}

async function call(path: string, params: Record<string, string>, init?: RequestInit): Promise<Response> {
  const key = tomtomKey();
  if (!key) throw new TomTomError("no-key");
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("key", key);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (e) {
    throw new TomTomError(e instanceof Error && e.name === "TimeoutError" ? "TomTom timed out" : "TomTom unreachable");
  }
  if (!res.ok) throw new TomTomError(`TomTom HTTP ${res.status}`);
  return res;
}

// ---------------------------------------------------------------- geometry helpers

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function distanceM(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearingDeg(a: LngLat, b: LngLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

function destination(p: LngLat, bearing: number, m: number): LngLat {
  const d = m / R;
  const b = rad(bearing);
  const lat1 = rad(p[1]);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 = rad(p[0]) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [deg(lon2), deg(lat2)];
}

/** Roadway bearing at the point of `coords` closest to `center`. */
export function bearingNear(coords: LngLat[], center: LngLat): number | null {
  if (coords.length < 2) return null;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const mid: LngLat = [(coords[i][0] + coords[i + 1][0]) / 2, (coords[i][1] + coords[i + 1][1]) / 2];
    const d = distanceM(mid, center);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return Math.round(bearingDeg(coords[best], coords[best + 1]));
}

const key = (p: LngLat) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;

// ---------------------------------------------------------------- flow segment

interface FlowJson {
  flowSegmentData?: {
    currentSpeed: number;
    freeFlowSpeed: number;
    currentTravelTime: number;
    freeFlowTravelTime: number;
    confidence: number;
    roadClosure: boolean;
    coordinates?: { coordinate?: { latitude: number; longitude: number }[] };
  };
}

/** Traffic Flow Segment Data at the bridge (absolute style, zoom 10, km/h). */
export async function flowSegment(center: LngLat): Promise<LiveFlow> {
  return cached(`flow:${key(center)}`, async () => {
    const res = await call("/traffic/services/4/flowSegmentData/absolute/10/json", { point: key(center), unit: "KMPH" });
    const j = (await res.json()) as FlowJson;
    const f = j.flowSegmentData;
    if (!f) throw new TomTomError("TomTom flow: empty response");
    return {
      currentSpeedKph: f.currentSpeed,
      freeFlowSpeedKph: f.freeFlowSpeed,
      currentTravelSec: f.currentTravelTime,
      freeFlowTravelSec: f.freeFlowTravelTime,
      confidence: f.confidence,
      roadClosure: f.roadClosure,
      coords: (f.coordinates?.coordinate ?? []).map((c) => [c.longitude, c.latitude] as LngLat),
      fetchedAt: new Date().toISOString(),
    };
  });
}

// ---------------------------------------------------------------- routing

interface RouteJson {
  routes?: {
    summary: { lengthInMeters: number; travelTimeInSeconds: number };
    legs: { points: { latitude: number; longitude: number }[] }[];
  }[];
}

async function route(from: LngLat, to: LngLat, avoid: { sw: LngLat; ne: LngLat } | null, id: string): Promise<Route> {
  const path = `/routing/1/calculateRoute/${key(from)}:${key(to)}/json`;
  const params = { traffic: "true", travelMode: "car", routeType: "fastest" };
  const body = avoid
    ? {
        avoidAreas: {
          rectangles: [
            {
              southWestCorner: { latitude: avoid.sw[1], longitude: avoid.sw[0] },
              northEastCorner: { latitude: avoid.ne[1], longitude: avoid.ne[0] },
            },
          ],
        },
      }
    : {};
  const res = await call(path, params, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json()) as RouteJson;
  const r = j.routes?.[0];
  if (!r) throw new TomTomError("TomTom routing: no route");
  return {
    id,
    coords: r.legs.flatMap((l) => l.points.map((p) => [p.longitude, p.latitude] as LngLat)),
    lengthKm: r.summary.lengthInMeters / 1000,
    travelMin: r.summary.travelTimeInSeconds / 60,
    source: "Live · TomTom",
    geometryKnown: true,
  };
}

export interface DetourResult {
  main: Route;
  detour: Route;
  /** Closest distance from the normal route to the bridge centre, metres. */
  mainMissM: number;
}

/**
 * Normal route and detour between two points ~1.5 km either side of the bridge along the road.
 * The detour avoids a small box around the bridge (POST calculateRoute with avoidAreas).
 * `segment` is the TomTom flow segment geometry; its ends are used as on-road anchors when long enough.
 */
export async function detourRoute(center: LngLat, bearing: number, opts: { lengthM?: number | null; segment?: LngLat[] } = {}): Promise<DetourResult> {
  const reach = 1500;
  const seg = opts.segment ?? [];
  const ends: LngLat[] = [];
  if (seg.length >= 2 && distanceM(seg[0], center) > 400 && distanceM(seg[seg.length - 1], center) > 400) {
    ends.push(seg[0], seg[seg.length - 1]);
  } else {
    ends.push(destination(center, (bearing + 180) % 360, reach), destination(center, bearing, reach));
  }
  const half = Math.max(60, (opts.lengthM ?? 0) / 2 + 25);
  const box = {
    sw: [destination(center, 270, half)[0], destination(center, 180, half)[1]] as LngLat,
    ne: [destination(center, 90, half)[0], destination(center, 0, half)[1]] as LngLat,
  };
  return cached(`route:${key(ends[0])}:${key(ends[1])}:${Math.round(half)}`, async () => {
    const [main, detour] = await Promise.all([route(ends[0], ends[1], null, "main"), route(ends[0], ends[1], box, "detour")]);
    const mainMissM = Math.min(...main.coords.map((c) => distanceM(c, center)));
    return { main, detour, mainMissM };
  });
}

// ---------------------------------------------------------------- tiles

/** Raw traffic flow raster tile (relative0, 256 px). */
export async function flowTile(z: number, x: number, y: number): Promise<ArrayBuffer> {
  const res = await call(`/traffic/map/4/tile/flow/relative0/${z}/${x}/${y}.png`, { tileSize: "256" });
  return res.arrayBuffer();
}
