// Road profile and vehicle trips for the scene. Vehicle counts come straight from the
// scenario's served / diverted vehicles per hour; positions and spacing are drawn with a
// seeded RNG so the same scenario always looks the same ("Modelled flow").
import { cumulative, densify, offsetPath, rng, type V2, type V3 } from "./geo";
import { laneCenter, type BridgeDims } from "./bridge-model";

export const LOOP_SEC = 120;
const MAX_DRAWN = 900;

export interface Profile {
  path: V3[];
  cum: number[];
  centerS: number;
  length: number;
  /** Point and heading at along-distance s from the bridge centre, offset b metres to the right. */
  place: (s: number, b: number) => { p: V3; dir: V2 };
}

/** Lift the road onto the bridge: deck height across the span, graded ramps either side. */
export function roadProfile(axis: V2[], centerS: number, d: BridgeDims): Profile {
  const flat = densify(axis, 6);
  const cum2 = cumulative(flat);
  // Re-find centre after densify (distances are preserved, so centerS still holds).
  const zAt = (s: number) => {
    const x = Math.abs(s - centerS) - d.L / 2;
    if (x <= 0) return d.H;
    if (x >= d.ramp) return 0.35;
    return Math.max(0.35, d.H * (1 - x / d.ramp));
  };
  const path: V3[] = flat.map((p, i) => [p[0], p[1], zAt(cum2[i])]);
  const cum = cumulative(path);
  const length = cum[cum.length - 1];
  const place = (s: number, b: number) => {
    const t = Math.max(0, Math.min(length, centerS + s));
    let i = binarySearch(cum, t);
    i = Math.min(i, path.length - 2);
    const a = path[i];
    const c = path[i + 1];
    const seg = cum[i + 1] - cum[i] || 1;
    const f = (t - cum[i]) / seg;
    const dx = c[0] - a[0];
    const dy = c[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const dir: V2 = [dx / l, dy / l];
    const right: V2 = [dir[1], -dir[0]];
    return {
      p: [a[0] + dx * f + right[0] * b, a[1] + dy * f + right[1] * b, zAt(t)] as V3,
      dir,
    };
  };
  return { path, cum, centerS, length, place };
}

export function binarySearch(cum: number[], s: number) {
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface LanePath {
  path: V3[];
  cum: number[];
  length: number;
}

export interface Trip {
  lane: number;
  t0: number;
  v: number; // m/s
  truck: boolean;
  ratio: number; // speed / free-flow speed
  route: "main" | "detour";
  timestamps: number[];
}

export interface FlowInput {
  vph: number;
  freeKph: number;
  ratio: number;
  /** Share of traffic in the +a direction (0.5 two-way, 1 one-way). */
  shareA: number;
  truckShare: number;
}

function lanePath(path: V3[], b: number, reverse: boolean, lift = 0.05): LanePath {
  let p = offsetPath(path, b).map((q) => [q[0], q[1], q[2] + lift] as V3);
  if (reverse) p = p.reverse();
  const cum = cumulative(p);
  return { path: p, cum, length: cum[cum.length - 1] };
}

/** Lane paths on the main road: open lanes only, each with its travel direction. */
export function mainLanes(profile: Profile, d: BridgeDims, closed: Set<number>) {
  const A: LanePath[] = [];
  const B: LanePath[] = [];
  for (let i = 0; i < d.lanes; i++) {
    if (closed.has(i)) continue;
    const b = laneCenter(d, i);
    if (i >= d.nB) A.push(lanePath(profile.path, b, false));
    else B.push(lanePath(profile.path, b, true));
  }
  // A direction with every lane closed shares the nearest open lane (alternating one-way).
  if (!A.length && B.length) A.push(lanePath(profile.path, laneCenter(d, d.nB - 1), false));
  if (!B.length && A.length && d.nB > 0) B.push(lanePath(profile.path, laneCenter(d, d.nB), true));
  return { A, B };
}

export function detourLanes(path: V3[]): { A: LanePath[]; B: LanePath[] } {
  const p = densify(path, 10);
  return { A: [lanePath(p, 1.8, false, 0)], B: [lanePath(p, 1.8, true, 0)] };
}

/** Generate repeatable trips for one road. Returns trips and how many real vehicles each drawn one stands for. */
export function makeTrips(
  lanes: LanePath[],
  laneOffset: number,
  dirLanes: { A: number[]; B: number[] },
  flow: FlowInput,
  route: "main" | "detour",
  seed: number,
  budget = MAX_DRAWN,
): { trips: Trip[]; per: number } {
  const trips: Trip[] = [];
  if (flow.vph <= 0 || !lanes.length) return { trips, per: 1 };
  const r = rng(seed);
  const speed = Math.max(1.2, (flow.freeKph / 3.6) * flow.ratio);
  const expected = (flow.vph / 3600) * LOOP_SEC;
  const per = Math.max(1, Math.ceil(expected / budget));
  for (const [dir, share] of [
    ["A", flow.shareA],
    ["B", 1 - flow.shareA],
  ] as const) {
    const ids = dirLanes[dir];
    if (!ids.length || share <= 0) continue;
    const n = Math.round((expected * share) / per);
    for (let k = 0; k < n; k++) {
      const lane = ids[Math.floor(r() * ids.length)];
      const L = lanes[lane - laneOffset];
      const v = speed * (0.92 + r() * 0.16);
      const base = ((k + r() * 0.8) / n) * LOOP_SEC;
      const travel = L.length / v;
      const truck = r() < flow.truckShare;
      // Copies a loop apart so the animation wraps without vehicles popping in.
      for (let c = 0; c <= Math.ceil(travel / LOOP_SEC); c++) {
        const t0 = base - c * LOOP_SEC;
        trips.push({ lane, t0, v, truck, ratio: flow.ratio, route, timestamps: L.cum.map((s) => t0 + s / v) });
      }
    }
  }
  return { trips, per };
}

/** Position and heading of a trip at time t, or null when it is off the road. */
export function tripAt(trip: Trip, lane: LanePath, t: number): { p: V3; dir: V2 } | null {
  const s = (t - trip.t0) * trip.v;
  if (s < 0 || s > lane.length) return null;
  const i = Math.min(binarySearch(lane.cum, s), lane.path.length - 2);
  const a = lane.path[i];
  const b = lane.path[i + 1];
  const seg = lane.cum[i + 1] - lane.cum[i] || 1;
  const f = (s - lane.cum[i]) / seg;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  return { p: [a[0] + dx * f, a[1] + dy * f, a[2] + (b[2] - a[2]) * f], dir: [dx / l, dy / l] };
}

export type SpeedBin = "free" | "slowed" | "congested";

/** Bins follow TomTom's relative-speed bands: at least 75 %, 40–75 %, under 40 % of free flow. */
export function speedBin(ratio: number): SpeedBin {
  return ratio >= 0.75 ? "free" : ratio >= 0.4 ? "slowed" : "congested";
}

export const SPEED_BINS: { bin: SpeedBin; label: string; range: string }[] = [
  { bin: "free", label: "Free flow", range: "75% of free-flow speed or more" },
  { bin: "slowed", label: "Slowed", range: "40 to 75%" },
  { bin: "congested", label: "Congested", range: "under 40%" },
];
