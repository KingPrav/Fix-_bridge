// Work-zone traffic model for one bridge and one day. Pure functions: no I/O.
//
// Per direction and hour h (deterministic input-output queue, 1-hour steps):
//   A(h)   = ADT x DOW[day] x H[day][h] x share(dir)                   demand, veh/h
//   C      = lanesOpen x c_wz(pc/h/ln) x fHV,  fHV = 1 / (1 + P_T (E_T - 1))
//   w(h)   = (Q(h-1) + max(0, A - C) / 2) / C x 60                     expected queue wait, min
//   p(h)   = 1 / (1 + exp(-theta (w - t_detour)))                      binary logit, divert vs wait
//   Div(h) = min(A, p x max(0, Q(h-1) + A - C))                        only the excess diverts
//   S(h)   = min(C, Q(h-1) + A - Div),  Q(h) = Q(h-1) + A - Div - S
//   delay  = (Q(h-1) + Q(h)) / 2 veh-h
// Detour check: Div / spare(h), spare(h) = C_det x (1 - u_peak x background(h)).
// Verdict on max over hours of max(bridge v/c after diversion, detour v/c): <=0.85 holds, <=1 strained, >1 fails.
// Road-user cost: rucFromFlows in cost-core.ts (FHWA-HOP-12-005 structure), shared with cost.ts.
import type {
  BridgeGeometry,
  ClosureType,
  DataTag,
  HourFlow,
  ThresholdResult,
  WorkZone,
} from "./types";
import { RUC, ROAD_USER_COST_SOURCES, rucFromFlows } from "./cost-core";

export type DayType = "weekday" | "saturday" | "sunday";

// ---------------------------------------------------------------- constants (all "Assumed", shown in the UI)

function norm(xs: number[]): number[] {
  const s = xs.reduce((a, b) => a + b, 0);
  return xs.map((x) => x / s);
}

/** Hourly share of daily traffic. Shapes follow FHWA TMG 2022 App. J (urban weekday two peaks, weekend single midday peak). */
export const HOURLY = {
  urbanWeekday: norm([1.0, 0.6, 0.45, 0.4, 0.6, 1.6, 4.2, 7.0, 7.2, 5.6, 5.0, 5.2, 5.5, 5.5, 5.9, 6.9, 7.6, 7.8, 6.0, 4.3, 3.4, 2.9, 2.2, 1.5]),
  ruralWeekday: norm([0.9, 0.6, 0.5, 0.5, 0.8, 1.8, 3.6, 5.6, 5.8, 5.5, 5.6, 5.9, 6.1, 6.2, 6.6, 7.4, 8.0, 7.6, 5.9, 4.4, 3.5, 2.8, 2.0, 1.3]),
  saturday: norm([2.0, 1.4, 1.0, 0.7, 0.6, 0.9, 1.6, 2.6, 4.0, 5.4, 6.6, 7.3, 7.6, 7.6, 7.4, 7.2, 7.0, 6.6, 5.9, 5.0, 4.2, 3.6, 2.9, 2.2]),
  sunday: norm([2.4, 1.7, 1.2, 0.8, 0.6, 0.7, 1.2, 2.0, 3.3, 5.0, 6.6, 7.6, 8.0, 8.0, 7.8, 7.5, 7.1, 6.6, 5.9, 5.0, 4.1, 3.3, 2.5, 1.6]),
};

/** Day-of-week factor = day volume / AADT. */
export const DOW = {
  urban: { weekday: 1.08, saturday: 0.86, sunday: 0.73 },
  rural: { weekday: 1.01, saturday: 0.97, sunday: 0.98 },
};

export const K = {
  truckPce: 2.0, // E_T, HCM passenger-car equivalent for trucks, level terrain
  defaultTruckPct: 5, // when Item 109 is blank
  peakDirShare: 0.55, // D: share of two-way traffic in the heavier direction
  // Base capacity, pc/h/ln
  capFreeway: 2200,
  capRuralMultilane: 2000,
  capRuralTwoLane: 1700,
  capRuralLocal: 1500,
  capUrbanArterial: 1000, // signal-controlled: ~1,900 sat. flow x g/C ~0.5
  capUrbanLocal: 800,
  // Work zone, freeway: HCM 2010 Exh. 10-14 average, pc/h/ln by lanes open (1, 2, 3+)
  wzFreeway: [1590, 1650, 1710],
  wzArterialFactor: 0.85, // non-freeway lane closure, x base
  shoulderFactor: 0.95, // all lanes open, shoulder closed
  alternatingCap: 1100, // one lane shared by both directions (flagger / signal), veh/h total
  // Diversion
  logitTheta: 0.25, // 1/min
  detourLaneCapUrban: 900, // veh/h per direction on the detour
  detourLaneCapRural: 1500,
  detourPeakUseUrban: 0.85, // background v/c on the detour at its own weekday peak
  detourPeakUseRural: 0.35,
  // Queue storage
  carSpacingM: 7.5,
  truckSpacingM: 18,
  // Road-user cost constants live in cost-core.ts (shared).
  vcHolds: 0.85,
  vcStrained: 1.0,
};

export const ASSUMPTIONS: { label: string; value: string; source: string; tag: DataTag }[] = [
  { label: "Hourly profile", value: "Urban weekday 2 peaks (7-9, 16-18); rural weekday PM peak; weekend midday peak", source: "Shapes per FHWA Traffic Monitoring Guide 2022, App. J (Fig. J-3); values set by us, not a count station", tag: "Assumed" },
  { label: "Day-of-week factor (urban)", value: "Weekday 1.08, Sat 0.86, Sun 0.73", source: "Batterman et al. 2015 via docs/research/01-traffic-events.md; TMG 2022 Fig. J-4", tag: "Assumed" },
  { label: "Day-of-week factor (rural)", value: "Weekday 1.01, Sat 0.97, Sun 0.98", source: "TMG 2022 Fig. J-4 (rural near 1.0, slight Saturday dip)", tag: "Assumed" },
  { label: "Truck PCE", value: "2.0", source: "HCM heavy-vehicle factor, level terrain", tag: "Assumed" },
  { label: "Truck share if Item 109 blank", value: "5%", source: "Placeholder", tag: "Assumed" },
  { label: "Peak-direction share (Item 102 = 2)", value: "55%", source: "TMG 2022 glossary (D near 50% urban); 55% used for commuter routes", tag: "Assumed" },
  { label: "Base capacity", value: "Freeway 2,200; rural multilane 2,000; rural 2-lane 1,700; rural local 1,500; urban arterial 1,000; urban collector/local 800 pc/h/ln", source: "HCM-style values by Item 26 and Item 28A; arterial = 1,900 sat. flow x g/C 0.5", tag: "Assumed" },
  { label: "Work-zone capacity, freeway", value: "1,590 / 1,650 / 1,710 pc/h/ln with 1 / 2 / 3+ lanes open", source: "HCM 2010 Exh. 10-14 via FHWA-HOP-13-042 App. D", tag: "Assumed" },
  { label: "Work-zone capacity, other roads", value: "0.85 x base per open lane", source: "Engineering judgement; no HCM value for interrupted flow", tag: "Assumed" },
  { label: "Shoulder closure", value: "0.95 x capacity", source: "Engineering judgement (lateral clearance)", tag: "Assumed" },
  { label: "One lane for both directions", value: "1,100 veh/h total", source: "Engineering judgement for flagger or temporary signal; not checked against HCM", tag: "Assumed" },
  { label: "Diversion", value: "Logit on queue wait vs detour time, theta 0.25/min, only excess demand diverts", source: "QuickZone rule (divert once a queue forms) + binary logit (Wisconsin route-choice work)", tag: "Assumed" },
  { label: "Detour spare capacity", value: "Per detour lane: urban 900 veh/h/dir at 85% peak use, rural 1,500 at 35%; 2 lanes/dir for freeways, else 1", source: "Engineering judgement; NBI has no detour capacity", tag: "Assumed" },
  { label: "Queue spacing", value: "7.5 m per car, 18 m per truck", source: "Common planning values", tag: "Assumed" },
  { label: "Verdict bands", value: "v/c <= 0.85 holds, <= 1.0 strained, > 1.0 fails", source: "Project rule", tag: "Assumed" },
  ...ROAD_USER_COST_SOURCES,
];

// ---------------------------------------------------------------- road class helpers

const FREEWAY = new Set(["01", "11", "12"]);

export function isUrban(fc: string): boolean {
  return Number(fc) >= 11;
}

function basePcPerLane(fc: string, lanesDir: number): number {
  if (FREEWAY.has(fc)) return K.capFreeway;
  if (fc === "02") return lanesDir >= 2 ? K.capRuralMultilane : K.capRuralTwoLane;
  if (fc === "06" || fc === "07") return K.capRuralTwoLane;
  if (fc === "08" || fc === "09") return K.capRuralLocal;
  if (fc === "14" || fc === "16") return K.capUrbanArterial;
  return K.capUrbanLocal;
}

function wzPcPerLane(fc: string, lanesDir: number, open: number): number {
  if (FREEWAY.has(fc)) return K.wzFreeway[Math.min(open, 3) - 1];
  return basePcPerLane(fc, lanesDir) * K.wzArterialFactor;
}

// ---------------------------------------------------------------- lanes by closure

interface Layout {
  /** Per direction: lanes before the closure. */
  before: number[];
  /** Per direction: lanes open. 0 = closed. */
  open: number[];
  /** Directional demand shares. */
  share: number[];
  /** One lane shared by both directions (alternating). */
  alternating: boolean;
  shoulder: boolean;
  notes: string[];
}

function layout(g: BridgeGeometry, closure: ClosureType): Layout {
  const notes: string[] = [];
  let lanes = g.lanesOn;
  if (lanes <= 0) {
    lanes = 2;
    notes.push("Item 28A lanes on the bridge is 0; assumed 2.");
  }
  const dir = g.traffic?.trafficDirection ?? 2;
  const shoulder = closure === "shoulder";
  const closed = (share: number[]): Layout => ({ before: share.map(() => 0), open: share.map(() => 0), share, alternating: false, shoulder: false, notes });

  if (dir === 1) {
    const share = [1];
    if (closure === "full") return closed(share);
    let open = lanes;
    if (closure === "one-lane") open = lanes - 1;
    if (closure === "half-width") open = Math.floor(lanes / 2);
    if (open <= 0) {
      notes.push(`Closing ${closure === "one-lane" ? "a lane" : "half the width"} of a ${lanes}-lane one-way bridge leaves no lane open; treated as a full closure.`);
      return closed(share);
    }
    return { before: [lanes], open: [open], share, alternating: false, shoulder, notes };
  }

  const share = [K.peakDirShare, 1 - K.peakDirShare];
  if (closure === "full") return closed(share);
  if (dir === 3 || lanes === 1) {
    // Already a one-lane bridge carrying both directions.
    if (closure === "none" || closure === "shoulder") return { before: [1, 1], open: [1, 1], share, alternating: true, shoulder, notes };
    notes.push("One-lane bridge (Item 102 = 3 or 1 lane): any lane closure is a full closure.");
    return closed(share);
  }
  const a = Math.ceil(lanes / 2);
  const b = lanes - a;
  if (closure === "none" || closure === "shoulder") return { before: [a, b], open: [a, b], share, alternating: false, shoulder, notes };
  if (closure === "one-lane") {
    if (a - 1 >= 1) {
      notes.push("One lane closed in the heavier direction; the other direction keeps all its lanes.");
      return { before: [a, b], open: [a - 1, b], share, alternating: false, shoulder: false, notes };
    }
    notes.push("Two-lane bridge: closing one lane leaves one lane for both directions (flagger or temporary signal).");
    return { before: [1, 1], open: [1, 1], share, alternating: true, shoulder: false, notes };
  }
  // half-width: both directions run on the remaining half (staged construction / crossover).
  const open = Math.floor(lanes / 2);
  if (open >= 2) {
    notes.push(`Half-width: both directions share ${open} lanes on the open half.`);
    return { before: [a, b], open: [Math.ceil(open / 2), Math.floor(open / 2)], share, alternating: false, shoulder: false, notes };
  }
  notes.push("Half-width on a two-lane bridge leaves one lane for both directions (flagger or temporary signal).");
  return { before: [1, 1], open: [1, 1], share, alternating: true, shoulder: false, notes };
}

/** Work zone for a closure type picked by the user (source "Assumed") or the crew plan ("Simulated"). */
export function buildZone(g: BridgeGeometry, closure: ClosureType, source: DataTag = "Assumed"): WorkZone {
  const l = layout(g, closure);
  const lanesOpen = l.alternating ? 1 : l.open.reduce((x, y) => x + y, 0);
  return { closure, lanesOpen, source };
}

// ---------------------------------------------------------------- the scenario

export interface DetourOverride {
  /** Extra km vs the normal route. */
  extraKm: number;
  /** Extra minutes vs the normal route. */
  extraMin: number;
  source: DataTag;
}

export interface ScenarioResult {
  hours: HourFlow[];
  threshold: ThresholdResult;
  assumptions: { label: string; value: string; source: string; tag: DataTag }[];
  detourKm: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r0 = (x: number) => Math.round(x);

export function hourlyProfile(urban: boolean, day: DayType): number[] {
  if (day === "saturday") return HOURLY.saturday;
  if (day === "sunday") return HOURLY.sunday;
  return urban ? HOURLY.urbanWeekday : HOURLY.ruralWeekday;
}

export function verdictFor(vc: number): ThresholdResult["verdict"] {
  return vc <= K.vcHolds ? "holds" : vc <= K.vcStrained ? "strained" : "fails";
}

export function scenario(g: BridgeGeometry, zone: WorkZone, dayType: DayType, detour?: DetourOverride): ScenarioResult {
  const t = g.traffic;
  const notes: string[] = [];
  const fc = t?.functionalClass ?? "19";
  const urban = isUrban(fc);

  // Demand inputs.
  // NBI codes 0 as "unknown"; geometry.ts maps it to null, but guard here too so direct callers get the fallback.
  let adt = t?.adt != null && t.adt > 0 ? t.adt : null;
  if (adt == null) {
    adt = t?.adtFallback ?? 1000;
    notes.push(`ADT unknown in NBI (Item 29 = 0 or blank); used the median for ${t?.functionalClassLabel ?? "its class"} (${r0(adt).toLocaleString("en-US")} veh/day). Treat results as indicative.`);
  } else if (t?.adtYear != null && t.adtYear < 2015) {
    notes.push(`ADT count is from ${t.adtYear} (Item 30); no growth applied.`);
  }
  let truckPct = t?.truckPct ?? null;
  if (truckPct == null) {
    truckPct = K.defaultTruckPct;
    notes.push(`Truck share blank (Item 109); assumed ${K.defaultTruckPct}%.`);
  }
  const PT = truckPct / 100;
  const fHV = 1 / (1 + PT * (K.truckPce - 1));

  // Detour.
  let detourKm: number;
  let detourMin: number;
  if (detour) {
    detourKm = Math.max(0, detour.extraKm);
    detourMin = Math.max(0, detour.extraMin);
    notes.push(`Detour from TomTom routing: +${r2(detourKm)} km, +${r2(detourMin)} min vs the normal route.`);
  } else {
    // Item 19: 0 and 199 mean "unknown" (geometry.ts already maps them to null).
    if (t?.detourKm != null && t.detourKm > 0 && t.detourKm !== 199) detourKm = t.detourKm;
    else {
      detourKm = t?.detourKmFallback ?? 3;
      notes.push(`Detour length unknown in NBI (Item 19 = 0, 199 or blank); used district ${t?.district ?? "?"} median of ${r2(detourKm)} km.`);
    }
    detourMin = (detourKm / (urban ? RUC.detourKmhUrban : RUC.detourKmhRural)) * 60;
  }

  const L = layout(g, zone.closure);
  notes.push(...L.notes);
  const H = hourlyProfile(urban, dayType);
  const dow = (urban ? DOW.urban : DOW.rural)[dayType];
  const dayVol = adt * dow;

  // Background use of the detour by hour, relative to its own weekday peak.
  const wk = hourlyProfile(urban, "weekday");
  const wkPeak = Math.max(...wk) * (urban ? DOW.urban : DOW.rural).weekday;
  // Freeway traffic spreads over parallel routes: 2 detour lanes per direction, else 1.
  const detCap = (urban ? K.detourLaneCapUrban : K.detourLaneCapRural) * (FREEWAY.has(fc) ? 2 : 1);
  const detUse = urban ? K.detourPeakUseUrban : K.detourPeakUseRural;
  const spare = (h: number) => Math.max(1, detCap * (1 - detUse * ((H[h] * dow) / wkPeak)));

  // Capacity per direction (veh/h), fixed over the day except alternating.
  const nDir = L.share.length;
  const dirCap = L.open.map((open, i) => {
    if (open === 0) return 0;
    const before = L.before[i];
    const lane = open < before ? wzPcPerLane(fc, before, open) : basePcPerLane(fc, before);
    return open * lane * fHV * (L.shoulder ? K.shoulderFactor : 1);
  });
  const spacingM = K.carSpacingM * (1 - PT) + K.truckSpacingM * PT;

  let Q = new Array<number>(nDir).fill(0);
  let hours: HourFlow[] = [];
  let queueVehH = 0;
  let divertedDay = 0;
  let maxQueueKm = 0;

  // Two passes so the overnight queue carries into hour 0; report the second.
  for (let pass = 0; pass < 2; pass++) {
    hours = [];
    queueVehH = 0;
    divertedDay = 0;
    maxQueueKm = 0;
    for (let h = 0; h < 24; h++) {
      const A = L.share.map((s) => dayVol * H[h] * s);
      let C = dirCap;
      if (L.alternating) {
        const altCap = K.alternatingCap * (L.shoulder ? K.shoulderFactor : 1);
        const want = A.map((a, i) => a + Q[i]);
        const tot = want.reduce((x, y) => x + y, 0) || 1;
        C = want.map((w) => (altCap * w) / tot);
      }
      let served = 0, div = 0, delay = 0, vcPre = 0, bridgeAfter = 0, detVc = 0, critA = 0, critC = 0;
      const nextQ = [...Q];
      for (let i = 0; i < nDir; i++) {
        const a = A[i], c = C[i], q0 = Q[i];
        let d: number, s: number, q1: number;
        if (c <= 0) {
          d = a; s = 0; q1 = 0;
          if (a > 0) { critA = a; critC = 0; }
          vcPre = Math.max(vcPre, a > 0 ? 9.99 : 0);
        } else {
          if (a / c >= vcPre) { critA = a; critC = c; }
          vcPre = Math.max(vcPre, a / c);
          const excess = Math.max(0, q0 + a - c);
          const wait = ((q0 + Math.max(0, a - c) / 2) / c) * 60;
          const p = 1 / (1 + Math.exp(-K.logitTheta * (wait - detourMin)));
          d = Math.min(a, p * excess);
          s = Math.min(c, q0 + a - d);
          q1 = q0 + a - d - s;
          bridgeAfter = Math.max(bridgeAfter, (q0 + a - d) / c);
        }
        detVc = Math.max(detVc, d / spare(h));
        served += s;
        div += d;
        delay += (q0 + q1) / 2;
        nextQ[i] = q1;
        const lanesBefore = Math.max(1, L.before[i] || g.lanesOn || 1);
        maxQueueKm = Math.max(maxQueueKm, (q1 * spacingM) / 1000 / lanesBefore);
      }
      Q = nextQ;
      const demand = A.reduce((x, y) => x + y, 0);
      const users = demand - div;
      queueVehH += delay;
      divertedDay += div;
      hours.push({
        hour: h,
        demandVph: r0(demand),
        capacityVph: r0(C.reduce((x, y) => x + y, 0)),
        servedVph: r0(served),
        divertedVph: r0(div),
        vc: r2(vcPre),
        queueVeh: r0(Q.reduce((x, y) => x + y, 0)),
        delayMinPerVeh: users > 0 ? r2((delay * 60) / users) : 0,
        detourVc: r2(detVc),
        systemVc: r2(Math.max(bridgeAfter, detVc)),
        critDemandVph: r0(critA),
        critCapacityVph: r0(critC),
      });
    }
  }

  // Threshold.
  let peak = hours[0];
  for (const x of hours) if ((x.systemVc ?? 0) > (peak.systemVc ?? 0) || ((x.systemVc ?? 0) === (peak.systemVc ?? 0) && x.demandVph > peak.demandVph)) peak = x;
  const peakVc = peak.systemVc ?? 0;
  const ruc = rucFromFlows({ queueVehHours: queueVehH, divertedPerDay: divertedDay, detourKm, detourMin, truckShare: PT });

  if (hours.some((x) => (x.detourVc ?? 0) > 1)) notes.push("Diverted traffic exceeds the detour's assumed spare capacity in some hours; detour queues are not modelled, so delay there is understated.");
  if (zone.closure !== "none" && zone.closure !== "full" && divertedDay === 0 && hours.every((x) => x.queueVeh === 0)) notes.push("Demand stays under the work-zone capacity all day; no queue or diversion.");
  notes.push("Speed-reduction delay through the work zone and crash costs are not included.");

  const threshold: ThresholdResult = {
    peakHour: peak.hour,
    peakVc: r2(peakVc),
    hoursOverCapacity: hours.filter((x) => x.vc > 1).length,
    maxQueueVeh: Math.max(...hours.map((x) => x.queueVeh)),
    maxQueueKm: r2(maxQueueKm),
    detourAddedMin: r2(detourMin),
    roadUserCostPerDay: r0(ruc),
    verdict: verdictFor(peakVc),
    notes,
    hoursOverThreshold: hours.filter((x) => (x.systemVc ?? 0) > 1).length,
    divertedPerDay: r0(divertedDay),
    queueDelayVehHours: r2(queueVehH),
  };

  return { hours, threshold, assumptions: ASSUMPTIONS, detourKm };
}
