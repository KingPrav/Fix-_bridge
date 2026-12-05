// Parametric bridge model from NBI geometry. Every part is an instance of a unit box,
// wedge or cylinder placed by a 4x4 matrix in the local metre frame (origin = bridge
// centre on the road, +a along the roadway, +b to the right of travel, z up).
import type { BridgeGeometry, WorkZone } from "@/lib/traffic/types";
import { placeMatrix } from "./meshes";
import type { V2, V3 } from "./geo";

export type Material = "concrete" | "steel" | "deck" | "earth" | "parapet" | "cone" | "barrier" | "barrierAlt" | "dark" | "truck" | "lamp";

export interface Part {
  m: number[];
  mat: Material;
  mesh?: "box" | "wedge" | "cyl";
}

export interface BridgeDims {
  L: number;
  W: number;
  RW: number;
  lanes: number;
  laneW: number;
  nA: number; // lanes in +a direction (right side)
  nB: number;
  clearance: number;
  depth: number;
  H: number; // deck top elevation
  ramp: number; // approach length each side
  spans: number[];
  kind: "slab" | "beam" | "box" | "girder-floorbeam" | "truss-deck" | "truss-thru" | "arch-deck" | "arch-thru" | "culvert";
  steel: boolean;
  skewDeg: number;
  /** Which values came from NBI and which are defaults (shown in the Bridge panel). */
  assumed: string[];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function kindOf(t: string): BridgeDims["kind"] {
  const s = t.toLowerCase();
  if (s.includes("slab")) return "slab";
  if (s.includes("culvert")) return "culvert";
  if (s.includes("truss")) return s.includes("thru") ? "truss-thru" : "truss-deck";
  if (s.includes("arch")) return s.includes("thru") ? "arch-thru" : "arch-deck";
  if (s.includes("girder and floorbeam")) return "girder-floorbeam";
  if (s.includes("box")) return "box";
  return "beam";
}

export function bridgeDims(g: BridgeGeometry, trafficDirection: number | null): BridgeDims {
  const assumed: string[] = [];
  const lanes = Math.max(1, g.lanesOn || 0);
  if (!g.lanesOn) assumed.push("1 lane (Item 28A blank)");
  let RW = g.roadwayWidthM ?? null;
  let W = g.deckWidthM ?? null;
  if (!RW && W) RW = Math.max(3.3 * lanes, W - 1.2);
  if (!RW) {
    RW = 3.6 * lanes + 1.2;
    assumed.push(`roadway ${RW.toFixed(1)} m (3.6 m per lane)`);
  }
  if (!W) {
    W = RW + 1.2;
    assumed.push(`deck ${W.toFixed(1)} m (roadway + parapets)`);
  }
  W = Math.max(W, RW + 0.8);
  let L = g.lengthM ?? null;
  if (!L) {
    L = 30;
    assumed.push("length 30 m (Item 49 blank)");
  }
  const kind = kindOf(g.structureType || "");
  const n = Math.max(1, Math.round(g.spans || 1));
  const spans: number[] = [];
  if (n >= 3 && g.maxSpanM && g.maxSpanM < L) {
    // Longest span in the middle, the rest shared evenly.
    const rest = (L - g.maxSpanM) / (n - 1);
    for (let i = 0; i < n; i++) spans.push(i === Math.floor(n / 2) ? g.maxSpanM : rest);
  } else {
    for (let i = 0; i < n; i++) spans.push(L / n);
  }
  const maxSpan = Math.max(...spans);
  let clearance = g.vertClearanceM && g.vertClearanceM > 0 && g.vertClearanceM < 40 ? g.vertClearanceM : null;
  if (!clearance) {
    clearance = kind === "culvert" ? 2 : g.overWater ? 4 : 5;
    assumed.push(`clearance ${clearance} m (Items 10/54B not coded)`);
  }
  const depth =
    kind === "slab" || kind === "culvert"
      ? clamp(maxSpan / 24, 0.45, 1.2)
      : kind.startsWith("truss") || kind.startsWith("arch")
        ? 1.1
        : kind === "box"
          ? clamp(maxSpan / 22, 0.9, 4)
          : clamp(maxSpan / 20, 0.8, 4);
  const H = clearance + depth;
  const oneWay = trafficDirection === 1;
  const nA = oneWay ? lanes : Math.ceil(lanes / 2);
  return {
    L,
    W,
    RW,
    lanes,
    laneW: RW / lanes,
    nA,
    nB: lanes - nA,
    clearance,
    depth,
    H,
    ramp: clamp(H / 0.045, 40, 240),
    spans,
    kind,
    steel: /steel|alumin|iron/i.test(g.structureKind || ""),
    skewDeg: clamp(g.skewDeg ?? 0, 0, 60),
    assumed,
  };
}

/** Lateral position (b) of lane i's centre, lanes numbered from the left edge (-b). */
export const laneCenter = (d: BridgeDims, i: number) => -d.RW / 2 + d.laneW * (i + 0.5);

export function buildBridge(d: BridgeDims, u: V2): Part[] {
  const parts: Part[] = [];
  const v: V2 = [u[1], -u[0]]; // right of travel
  const at = (a: number, b: number, z: number): V3 => [u[0] * a + v[0] * b, u[1] * a + v[1] * b, z];
  const sk = (d.skewDeg * Math.PI) / 180;
  // Pier/abutment lines run across the deck, rotated by the skew.
  const across: V2 = [v[0] * Math.cos(sk) + u[0] * Math.sin(sk), v[1] * Math.cos(sk) + u[1] * Math.sin(sk)];
  const box = (c: V3, dir: V2, pitch: number, size: V3, mat: Material) => parts.push({ m: placeMatrix(c, dir, pitch, size), mat });
  const cyl = (c: V3, h: number, r: number, mat: Material) => parts.push({ m: placeMatrix(c, u, 0, [r * 2, r * 2, h]), mat, mesh: "cyl" });
  const struct: Material = d.steel ? "steel" : "concrete";
  const { L, W, H } = d;
  const deckT = d.kind === "slab" || d.kind === "culvert" ? d.depth : 0.25;
  const soffit = H - deckT; // underside of deck slab

  // Deck, parapets, sidewalks.
  box(at(0, 0, H - deckT / 2), u, 0, [L, W, deckT], "concrete");
  for (const s of [-1, 1]) {
    box(at(0, s * (W / 2 - 0.2), H + 0.43), u, 0, [L, 0.4, 0.86], "parapet");
    const walk = (W - d.RW) / 2 - 0.4;
    if (walk > 0.8) box(at(0, s * (d.RW / 2 + walk / 2), H + 0.1), u, 0, [L, walk, 0.2], "parapet");
  }

  // Span boundaries along a.
  const bounds = [-L / 2];
  for (const s of d.spans) bounds.push(bounds[bounds.length - 1] + s);

  // Superstructure by NBI Item 43B design type.
  let bearingZ = soffit; // where piers stop
  if (d.kind === "beam" || d.kind === "box" || d.kind === "girder-floorbeam") {
    const gd = d.depth - 0.25;
    if (d.kind === "girder-floorbeam") {
      for (const s of [-1, 1]) box(at(0, s * (W / 2 + 0.3), soffit - gd * 0.6 + (gd * 1.6) / 2), u, 0, [L, 0.6, gd * 1.6], struct);
      for (let a = -L / 2 + 2.5; a < L / 2; a += 5) box(at(a, 0, soffit - (gd * 0.6) / 2), across, 0, [W, 0.35, gd * 0.6], struct);
      bearingZ = soffit - gd * 0.6;
    } else if (d.kind === "box" && W < 14) {
      box(at(0, 0, soffit - gd / 2), u, 0, [L, W * 0.6, gd], struct);
      bearingZ = soffit - gd;
    } else {
      const n = Math.max(3, Math.round((W - 1) / (d.kind === "box" ? 1.3 : 2.6)) + 1);
      const wb = d.kind === "box" ? 1.0 : 0.45;
      for (let k = 0; k < n; k++) {
        const b = -(W - 1.2) / 2 + ((W - 1.2) * k) / (n - 1);
        box(at(0, b, soffit - gd / 2), u, 0, [L, wb, gd], struct);
        if (d.kind === "beam" && d.steel) {
          // Bottom flange reads as an I-girder at this distance.
          box(at(0, b, soffit - gd + 0.04), u, 0, [L, wb * 1.8, 0.08], struct);
        }
      }
      bearingZ = soffit - gd;
    }
  } else if (d.kind.startsWith("truss")) {
    const thru = d.kind === "truss-thru";
    for (let i = 0; i < d.spans.length; i++) {
      const a0 = bounds[i];
      const span = d.spans[i];
      const ht = clamp(span / (thru ? 7 : 9), 3.5, 12);
      const z0 = thru ? soffit : soffit - ht;
      const np = Math.max(2, Math.round(span / ht));
      const pl = span / np;
      const off = thru ? W / 2 + 0.3 : W / 2 - 1;
      for (const s of [-1, 1]) {
        const b = s * off;
        box(at(a0 + span / 2, b, z0), u, 0, [span, 0.5, 0.5], struct);
        box(at(a0 + span / 2, b, z0 + ht), u, 0, [span - (thru ? pl : 0), 0.5, 0.5], struct);
        for (let k = 0; k <= np; k++) {
          const a = a0 + k * pl;
          const isEnd = k === 0 || k === np;
          if (!(thru && isEnd)) box(at(a, b, z0 + ht / 2), u, 0, [0.35, 0.35, ht], struct);
          if (k < np) {
            // Warren diagonals, alternating.
            const up = k % 2 === 0;
            const pitch = Math.atan2(up ? ht : -ht, pl);
            box(at(a + pl / 2, b, z0 + ht / 2), u, pitch, [Math.hypot(pl, ht), 0.3, 0.3], struct);
          }
        }
      }
      if (thru) for (let k = 1; k < np; k++) box(at(a0 + k * pl, 0, z0 + ht), across, 0, [off * 2, 0.3, 0.3], struct);
      else for (let k = 0; k <= np; k++) box(at(a0 + k * pl, 0, z0 + 0.2), across, 0, [off * 2, 0.3, 0.3], struct);
    }
    bearingZ = thru ? soffit : soffit - clamp(Math.max(...d.spans) / 9, 3.5, 12);
  } else if (d.kind.startsWith("arch")) {
    const thru = d.kind === "arch-thru";
    for (let i = 0; i < d.spans.length; i++) {
      const a0 = bounds[i];
      const span = d.spans[i];
      const rise = thru ? clamp(span / 5, 4, 30) : Math.max(1.5, soffit - 0.6);
      const zs = thru ? soffit : 0.2; // springing
      const zf = (t: number) => zs + rise * (1 - (2 * t - 1) ** 2);
      const segs = 18;
      for (const s of [-1, 1]) {
        const b = s * (thru ? W / 2 + 0.3 : W / 2 - 1.2);
        for (let k = 0; k < segs; k++) {
          const t0 = k / segs;
          const t1 = (k + 1) / segs;
          const p0 = [a0 + t0 * span, zf(t0)];
          const p1 = [a0 + t1 * span, zf(t1)];
          const pitch = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
          box(at((p0[0] + p1[0]) / 2, b, (p0[1] + p1[1]) / 2), u, pitch, [Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + 0.15, 0.9, 0.9], struct);
        }
        // Spandrel columns (deck arch) or hangers (through arch).
        for (let a = 3; a < span - 2; a += 3.5) {
          const z = zf(a / span);
          if (thru) {
            if (z - soffit > 1) box(at(a0 + a, b, (z + soffit) / 2), u, 0, [0.12, 0.12, z - soffit], "steel");
          } else if (soffit - z > 0.6) {
            box(at(a0 + a, b, (z + soffit) / 2), u, 0, [0.45, 0.45, soffit - z], struct);
          }
        }
      }
      if (thru) for (let a = span * 0.3; a <= span * 0.7; a += 4) box(at(a0 + a, 0, zf(a / span) - 0.2), across, 0, [W + 0.6, 0.35, 0.35], struct);
    }
    bearingZ = thru ? soffit : 0.2;
  }

  // Piers at interior span boundaries (skewed with Item 34).
  for (let i = 1; i < bounds.length - 1; i++) {
    const a = bounds[i];
    const capH = 1.1;
    const top = bearingZ;
    if (top < 1) continue;
    box(at(a, 0, top - capH / 2), across, 0, [W * 0.92, 1.3, capH], "concrete");
    const nc = Math.max(2, Math.round(W / 7) + 1);
    const colH = top - capH + 1;
    for (let k = 0; k < nc; k++) {
      const b = -W * 0.36 + (W * 0.72 * k) / (nc - 1);
      const c: V3 = [across[0] * b + u[0] * a, across[1] * b + u[1] * a, colH / 2 - 1];
      cyl(c, colH, 0.55, "concrete");
    }
  }

  // Abutments, wing walls and the approach embankments.
  for (const s of [-1, 1]) {
    const a = s * (L / 2 + 0.6);
    box(at(a, 0, (soffit - 1) / 2), across, 0, [W + 1.4, 1.4, soffit + 1], "concrete");
    const fill: V3 = at(s * (L / 2 + 1.2 + d.ramp / 2), 0, (H - 0.3) / 2 - 0.15);
    parts.push({ m: placeMatrix(fill, [u[0] * s, u[1] * s], 0, [d.ramp, W + 3, H - 0.3]), mat: "earth", mesh: "wedge" });
  }
  return parts;
}

/** Work-zone hardware: cones, barriers, arrow board and a crew truck, placed on the deck. */
export function buildWorkZone(
  d: BridgeDims,
  zone: WorkZone,
  place: (s: number, b: number) => { p: V3; dir: V2 },
): { parts: Part[]; closedLanes: Set<number> } {
  const parts: Part[] = [];
  const closed = new Set<number>();
  const push = (s: number, b: number, dz: number, size: V3, mat: Material, turn = false) => {
    const { p, dir } = place(s, b);
    const dd: V2 = turn ? [-dir[1], dir[0]] : dir;
    parts.push({ m: placeMatrix([p[0], p[1], p[2] + dz], dd, 0, size), mat });
  };
  const cone = (s: number, b: number) => {
    push(s, b, 0.36, [0.36, 0.36, 0.72], "cone");
    push(s, b, 0.02, [0.42, 0.42, 0.04], "dark");
  };
  if (zone.closure === "none") return { parts, closedLanes: closed };

  const half = d.L / 2;
  const start = -half - 25; // work area starts before the bridge for +a traffic
  const end = half + 10;
  if (zone.closure === "full") {
    for (let i = 0; i < d.lanes; i++) closed.add(i);
    for (const s of [-1, 1]) {
      const at = s * (half + d.ramp + 4);
      for (const z of [0.5, 1.0]) push(at, 0, z, [0.25, d.RW, 0.22], z === 1 ? "barrier" : "barrierAlt", false);
      for (const b of [-d.RW / 2 + 0.3, d.RW / 2 - 0.3]) push(at, b, 0.6, [0.12, 0.12, 1.2], "dark");
      for (let b = -d.RW / 2 + 0.6; b < d.RW / 2; b += 1.5) cone(at - s * 3, b);
      // Jersey barriers across the deck ends.
      for (let b = -d.RW / 2 + 1; b < d.RW / 2; b += 2.1) push(s * (half - 1), b, 0.45, [2, 0.6, 0.9], Math.round((b + d.RW / 2) / 2.1) % 2 ? "barrier" : "barrierAlt", true);
    }
    return { parts, closedLanes: closed };
  }

  const k = zone.closure === "shoulder" ? 0 : Math.max(1, Math.min(d.lanes - 1, d.lanes - zone.lanesOpen));
  for (let i = d.lanes - k; i < d.lanes; i++) closed.add(i);
  // Boundary between open and closed lanes; shoulder work hugs the right edge.
  const edge = zone.closure === "shoulder" ? d.RW / 2 - 0.9 : d.RW / 2 - k * d.laneW;
  const taper = zone.closure === "shoulder" ? 25 : Math.min(60, 15 * k + 30);

  // Taper cones, from the right edge in to the lane line.
  for (let s = start - taper; s <= start; s += 4) {
    const t = (s - (start - taper)) / taper;
    cone(s, d.RW / 2 - 0.3 + (edge - (d.RW / 2 - 0.3)) * t);
  }
  // Barrier run along the work area, alternating colours.
  let alt = false;
  for (let s = start + 1; s < end; s += 2.05) {
    push(s, edge + 0.35, 0.45, [2, 0.55, 0.9], alt ? "barrierAlt" : "barrier");
    alt = !alt;
  }
  for (let s = end; s < end + 15; s += 5) cone(s, edge + 0.4 + ((s - end) / 15) * (d.RW / 2 - edge - 0.6));
  // Arrow board on a trailer at the head of the taper.
  const ab = start - taper - 8;
  const bl = Math.min(d.RW / 2 - 1.2, edge + (d.RW / 2 - edge) / 2);
  push(ab, bl, 0.6, [2.4, 1.6, 0.9], "dark");
  push(ab, bl, 2.0, [0.15, 2.4, 1.3], "dark");
  push(ab - 0.1, bl, 2.0, [0.1, 1.9, 0.5], "lamp");
  // Crew truck with a crash attenuator in the closed lane.
  if (zone.closure !== "shoulder") {
    const tb = edge + (d.RW / 2 - edge) / 2 + 0.2;
    push(0, tb, 1.5, [7.5, 2.4, 2.6], "truck");
    push(-4.6, tb, 0.9, [1.6, 2.2, 1.2], "barrier");
  }
  return { parts, closedLanes: closed };
}
