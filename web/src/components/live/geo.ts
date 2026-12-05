// Small geometry helpers for the work-zone scene. Everything in the scene lives in a
// local metre frame (x east, y north, z up) centred on the bridge, which deck.gl draws
// with COORDINATE_SYSTEM.METER_OFFSETS around the bridge's LngLat.
import type { LngLat } from "@/lib/traffic/types";

export type V2 = [number, number];
export type V3 = [number, number, number];

const M_PER_DEG = 111_320;

export interface LocalFrame {
  origin: LngLat;
  toLocal: (p: LngLat) => V2;
  toLngLat: (p: V2) => LngLat;
}

export function localFrame(origin: LngLat): LocalFrame {
  const kx = M_PER_DEG * Math.cos((origin[1] * Math.PI) / 180);
  return {
    origin,
    toLocal: (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * M_PER_DEG],
    toLngLat: (p) => [origin[0] + p[0] / kx, origin[1] + p[1] / M_PER_DEG],
  };
}

/** Unit vector for a compass bearing (degrees clockwise from north). */
export function bearingVec(bearing: number): V2 {
  const r = (bearing * Math.PI) / 180;
  return [Math.sin(r), Math.cos(r)];
}

export function vecBearing(v: V2): number {
  return ((Math.atan2(v[0], v[1]) * 180) / Math.PI + 360) % 360;
}

export const dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
export const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
export const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
export const scale = (a: V2, k: number): V2 => [a[0] * k, a[1] * k];
export const len = (a: V2) => Math.hypot(a[0], a[1]);

/** Closest point on segment ab to p, with the parameter t in [0, 1]. */
export function closestOnSegment(p: V2, a: V2, b: V2): { q: V2; t: number; d: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab) || 1e-9;
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  const q = add(a, scale(ab, t));
  return { q, t, d: len(sub(p, q)) };
}

/** Cumulative distance along a polyline. */
export function cumulative(path: V2[] | V3[]): number[] {
  const out = [0];
  for (let i = 1; i < path.length; i++) {
    out.push(out[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  }
  return out;
}

/** Offset a polyline sideways by `d` metres (positive = right of travel). Miter-free, fine for gentle roads. */
export function offsetPath(path: V3[], d: number): V3[] {
  if (d === 0 || path.length < 2) return path;
  return path.map((p, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    // right normal of (dx, dy) is (dy, -dx)
    return [p[0] + (dy / l) * d, p[1] + (-dx / l) * d, p[2]];
  });
}

/** Resample a polyline every `step` metres so offsets and elevation profiles stay smooth. */
export function densify<T extends V2 | V3>(path: T[], step: number): T[] {
  const out: T[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push(a.map((v, j) => v + (b[j] - v) * t) as T);
    }
  }
  if (path.length) out.push(path[path.length - 1]);
  return out;
}

/** mulberry32: small seeded RNG so the same scenario always draws the same vehicles. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
