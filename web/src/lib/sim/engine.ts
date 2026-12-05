// Dispatch engine (Simulated). Pure TypeScript, no React, no I/O: runs on the server
// (default scenario, cached) and in a Web Worker (re-runs).
//
// Each week the decision layer proposes jobs in score order within an hours budget
// (safety first, then a preservation share and a repair share). Then, round by round:
//   1. Announce. Every proposed job goes out at once to its candidate crews.
//   2. Respond, simultaneously. Every crew agent evaluates every announcement against
//      the same snapshot of the shared clock (nobody's answer depends on another's in
//      the same round): skill -> district -> booked-through -> winter -> weather ->
//      hours -> closure block. It bids, counters (split) or declines with a reason.
//   3. Resolve. The decision layer awards jobs in score order to the lowest bid that
//      still fits once earlier awards in the round are booked. Conflicts it resolves:
//      one crew per bridge closure per day, a shared contractor overtime pool, the
//      corridor rule (one lane closure per route per day), and a crew's hours already
//      taken this round. A bid that loses a conflict falls to the next bid.
//   4. Repair. A job nobody can take gets one repair rule per reason and is announced
//      again next round, up to maxRounds per week.
// Crews then work their own queues in parallel on the shared day clock. A seeded RNG
// (mulberry32) draws each crew's actual/estimated hours, so a run is repeatable.
import { roadUserCostPerDay } from "@/lib/traffic/cost";
import type {
  BidBreakdown,
  BlockedBy,
  ConflictRule,
  ContentionEvent,
  CrewDayCell,
  DecidingRule,
  DecisionPattern,
  DeclineReason,
  MatrixCell,
  ParallelDay,
  TraceRepair,
  TraceResponse,
  TraceRound,
  WorkType,
} from "@/lib/workflows/dispatch-types";
import { CONFLICT_LABEL } from "@/lib/workflows/dispatch-types";
import { addDays, applySnowAftermath, buildDays, parseIso } from "./calendar";
import {
  PRODUCTIVITY,
  REASON_LABEL,
  type BridgeIn,
  type CrewIn,
  type CrewWeek,
  type DayState,
  type EventSpot,
  type JobIn,
  type JobOut,
  type Kpis,
  type Reason,
  type SimInput,
  type SimParams,
  type SimResult,
} from "./types";

// ---------------------------------------------------------------- assumptions (shown in the UI)

export const ASSUMPTIONS = {
  travelKmh: 40, // average travel speed between sites
  detourFactor: 1.3, // road distance / straight-line distance
  inHouseRate: 95, // USD per crew-hour
  contractorRate: 165,
  coldProtection: 1.15, // contractor hours multiplier for cold-weather protection
  overtimeShare: 0.2, // shared contractor overtime pool, share of contractors' weekly hours
  overtimePenalty: 0.5, // bid hours added per overtime hour
  crossDistrictH: 2, // bid penalty for working outside the home district
  contractorPremium: 0.25, // share of work hours added to a contractor's bid
  maxMoves: 4,
  corridorKm: 3, // corridor rule: one lane closure per route within 3 km per day // a non-safety job moved this many times is deferred (stability)
};

// ---------------------------------------------------------------- helpers

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

const travelHours = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  (haversineKm(a.lat, a.lon, b.lat, b.lon) * ASSUMPTIONS.detourFactor) / ASSUMPTIONS.travelKmh;

/** Metres from a point to an event footprint (circle or buffered route). */
function distanceToEventM(e: EventSpot, lat: number, lon: number): number {
  if (!e.route || e.route.length < 2) return haversineKm(lat, lon, e.lat, e.lon) * 1000;
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  let best = Infinity;
  for (let i = 0; i < e.route.length - 1; i++) {
    const [x1, y1] = [(e.route[i][0] - lon) * kx, (e.route[i][1] - lat) * ky];
    const [x2, y2] = [(e.route[i + 1][0] - lon) * kx, (e.route[i + 1][1] - lat) * ky];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x1 + t * dx, y1 + t * dy));
  }
  return best;
}

const WINTER_MONTHS = new Set([12, 1, 2, 3]);
const monthOf = (iso: string) => Number(iso.slice(5, 7));
const weatherKey = (d: BridgeIn["district"]) => (d === "01" ? "01" : "06");

function gatePasses(gate: JobIn["gate"], state: DayState, iso: string): boolean {
  if (PRODUCTIVITY[state] === 0) return false;
  if (gate === "dry") return state === "workable" || state === "cold";
  if (gate === "warm") return state === "workable" && !WINTER_MONTHS.has(monthOf(iso)); // paint/sealer need 45 °F+
  return true;
}

export function fmtDate(iso: string): string {
  const d = parseIso(iso);
  return d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

const LIVE: Record<JobIn["closure"], "none" | "one-lane" | "full"> = { none: "none", lane: "one-lane", full: "full" };

/** Road-user cost per closure weekday from the shared traffic model (Modelled). Null when ADT is unknown. */
export function userCostPerDay(b: BridgeIn, closure: JobIn["closure"]): number | null {
  if (closure === "none") return 0;
  if (b.adt == null) return null;
  return roadUserCostPerDay({
    adt: b.adt,
    detourKm: b.detourKm,
    closure: LIVE[closure],
    truckPct: b.truckPct,
    lanes: b.lanes,
    functionalClass: b.functionalClass,
    trafficDirection: b.trafficDirection,
    dayType: "weekday",
  }).usd;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------- internal state

interface Job extends JobIn {
  remaining: number; // estimated hours left
  earliestDay: number;
  dueDay: number | null;
  notBeforeWeek: number;
  out: JobOut;
  pBridge: number;
  createdDay: number | null;
}

interface Ann {
  job: Job;
  targets: string[];
  day: number;
  triedContractor: boolean;
  triedCross: boolean;
  conflictRetry: boolean;
  trace?: TraceRound;
}

type Resp =
  | { kind: "bid"; crew: CrewIn; bid: BidBreakdown; need: number; note: string }
  | { kind: "counter"; crew: CrewIn; bid: BidBreakdown; need: number; offer: number; note: string }
  | { kind: "decline"; crew: CrewIn; reason: Reason; detail: string };

const STAGE: Record<Reason, number> = { skill: 0, district: 1, booked: 2, winter: 3, weather: 4, hours: 5, blocked: 6 };

const PATH_FROM: Record<Reason, string> = {
  skill: "Skill decline",
  district: "Outside district",
  booked: "Home crews booked",
  winter: "Winter limit",
  weather: "Weather",
  hours: "Hours short",
  blocked: "Closure blocked",
};
const CONFLICT_FROM: Record<ConflictRule, string> = {
  "bridge-closure": "Bridge closure taken",
  corridor: "Corridor closure taken",
  "contractor-pool": "Contractor pool empty",
  "crew-capacity": "Crew taken this round",
};

// ---------------------------------------------------------------- engine

export function runSim(input: SimInput, params: SimParams): SimResult {
  const t0 = Date.now();
  const rng = mulberry32(params.seed);
  const days = buildDays(params.quarterStart, params.weatherYear, input.storms);
  applySnowAftermath(days);
  const nDays = days.length;
  const weeks = Array.from({ length: 13 }, (_, w) => ({ index: w, start: days[w * 5].date, end: days[w * 5 + 4].date }));
  const lastDate = days[nDays - 1].date;
  const qYear = Number(params.quarterStart.slice(0, 4));

  const bridges = new Map(input.bridges.map((b) => [b.id, b]));
  const crews = input.crews;
  const crewById = new Map(crews.map((c) => [c.id, c]));
  const declines: Record<Reason, number> = { skill: 0, district: 0, booked: 0, winter: 0, weather: 0, hours: 0, blocked: 0 };
  let counters = 0;
  let repairs = 0;
  let maxRoundUsed = 0;
  let shiftedByEvents = 0;
  const contention: ContentionEvent[] = [];
  /** Crews that declined winter work in a week: idle days that week read "blocked: winter limit". */
  const winterDeclined = new Set<string>();

  // Crew capacity per day (crew-hours), after booking and weather.
  const base = new Map(crews.map((c) => [c.id, c.hoursPerWeek / 5]));
  const capLeft = new Map<string, number[]>();
  const idleWhy = new Map<string, (BlockedBy | null)[]>();
  for (const c of crews) {
    const arr: number[] = [];
    const idl: (BlockedBy | null)[] = [];
    for (const d of days) {
      if (d.date <= c.bookedThrough) {
        arr.push(0);
        idl.push("booked");
        continue;
      }
      const f = PRODUCTIVITY[d.state[weatherKey(c.district)]];
      arr.push(base.get(c.id)! * f);
      idl.push(f === 0 ? "weather" : d.holiday && !d.holiday.counties ? "holiday" : null);
    }
    capLeft.set(c.id, arr);
    idleWhy.set(c.id, idl);
  }
  // Shared contractor overtime pool per week (Assumed): both contractors draw from it.
  const poolSize = params.contractorOvertime
    ? crews.filter((c) => c.contractor).reduce((s, c) => s + c.hoursPerWeek, 0) * ASSUMPTIONS.overtimeShare
    : 0;
  const pool = Array.from({ length: 13 }, () => poolSize);
  const poolLastJob: (string | null)[] = Array.from({ length: 13 }, () => null);
  const position = new Map(crews.map((c) => [c.id, { ...c.yard }]));
  /** bridge|day -> crew holding the closure; corridor|day -> bridge holding the corridor. */
  const closureHold = new Map<string, { crew: string; jobId: string }>();
  const corridorHold = new Map<string, { bridgeId: string; jobId: string; lat: number; lon: number }[]>();
  /** Another bridge on the same route within the corridor radius holding a lane closure that day. */
  const corridorHolder = (b: BridgeIn, day: number) =>
    (corridorHold.get(`${b.corridor}|${day}`) ?? []).find(
      (h) => h.bridgeId !== b.id && haversineKm(h.lat, h.lon, b.lat, b.lon) <= ASSUMPTIONS.corridorKm,
    ) ?? null;

  const dayIndexOfDate = (iso: string) => {
    if (iso <= days[0].date) return 0;
    const i = days.findIndex((d) => d.date >= iso);
    return i < 0 ? nDays : i;
  };

  // Closure blocks: holidays (calendar rule) and engineer-placed events (Assumed).
  const blockCache = new Map<string, string | null>();
  function blockedBy(b: BridgeIn, day: number): string | null {
    const key = `${b.id}|${day}`;
    if (blockCache.has(key)) return blockCache.get(key)!;
    const d = days[day];
    let why: string | null = null;
    if (d.holiday && (!d.holiday.counties || (b.county != null && d.holiday.counties.includes(b.county)))) {
      why = `${d.holiday.name} (calendar rule)`;
    }
    if (!why) {
      for (const e of params.events) {
        if (d.date < e.start || d.date > e.end) continue;
        if (distanceToEventM(e, b.lat, b.lon) <= e.radiusM) {
          why = `${e.name} (assumed event)`;
          break;
        }
      }
    }
    blockCache.set(key, why);
    return why;
  }

  const rucCache = new Map<string, number | null>();
  const ruc = (b: BridgeIn, closure: JobIn["closure"]) => {
    const k = `${b.id}|${closure}`;
    if (!rucCache.has(k)) rucCache.set(k, userCostPerDay(b, closure));
    return rucCache.get(k)!;
  };

  // ------------------------------------------------------------ jobs
  const jobs: Job[] = [];
  const addPath = (j: Job, from: string, to: string) => {
    if (!j.out.paths.some((p) => p.from === from && p.to === to)) j.out.paths.push({ from, to });
  };
  const makeJob = (j: JobIn, createdDay: number | null = null): Job | null => {
    const b = bridges.get(j.bridgeId);
    if (!b) return null;
    let earliestDay = 0;
    let afterQuarter = false;
    if (j.earliestMonth) {
      let target = `${qYear}-${String(j.earliestMonth).padStart(2, "0")}-01`;
      if (target < params.quarterStart && j.earliestMonth >= 4 && WINTER_MONTHS.has(monthOf(params.quarterStart))) {
        target = `${qYear + 1}-${String(j.earliestMonth).padStart(2, "0")}-01`;
      }
      if (target > params.quarterStart) {
        if (target > lastDate) afterQuarter = true;
        else earliestDay = dayIndexOfDate(target);
      }
    }
    if (createdDay != null) earliestDay = Math.max(earliestDay, createdDay + 1);
    const dueDay = j.due ? Math.min(nDays - 1, dayIndexOfDate(j.due)) : null;
    const job: Job = {
      ...j,
      remaining: j.estHours,
      earliestDay: afterQuarter ? nDays : Math.min(earliestDay, nDays),
      dueDay,
      notBeforeWeek: afterQuarter ? 13 : Math.floor(Math.min(earliestDay, nDays - 1) / 5),
      pBridge: b.probability ?? 0,
      createdDay,
      out: {
        id: j.id,
        bridgeId: j.bridgeId,
        stepId: j.stepId,
        stepTitle: j.stepTitle,
        workType: j.workType,
        skill: j.skill,
        stream: j.stream,
        source: j.source,
        closure: j.closure,
        estHours: j.estHours,
        hoursDone: 0,
        crew: null,
        status: afterQuarter ? "to-april" : "unassigned",
        segments: [],
        doneDay: null,
        firstWeek: -1,
        moves: 0,
        score: 0,
        scoreParts: { risk: 0, agency: 0, user: 0, urgency: 0, stability: 0 },
        riskReduced: 0,
        agencyCost: j.cost,
        labourCost: 0,
        userCostPerDay: ruc(b, j.closure),
        userCost: 0,
        binding: [],
        whyNot: [],
        simulated: j.simulated,
        assumed: j.assumed,
        note: j.note,
        createdDay,
        startDay: null,
        endDay: null,
        trace: [],
        decidedBy: "not-offered",
        paths: [],
      },
    };
    if (j.earliestMonth && (earliestDay > 0 || afterQuarter)) {
      addBinding(job, `Season: not before 1 ${monthName(j.earliestMonth)} (end of the salting season or paint temperatures)`);
    }
    if (afterQuarter) {
      job.out.whyNot.push(`Season: starts 1 ${monthName(j.earliestMonth!)}, after this quarter`);
      addPath(job, "Season limit", "April");
    }
    jobs.push(job);
    return job;
  };

  for (const j of input.jobs) {
    // Inspection access is a crew job only when the inspection falls due in the quarter.
    if (j.source === "inspection") {
      if (!j.due || j.due > lastDate) continue;
      makeJob(j.due < params.quarterStart ? { ...j, due: params.quarterStart } : j);
      continue;
    }
    makeJob(j);
  }

  // Normalisers for the score (fixed per run).
  const agencyEst = (j: Job) => (j.cost ?? 0) + j.estHours * ASSUMPTIONS.inHouseRate;
  const userEst = (j: Job) => (j.out.userCostPerDay ?? 0) * Math.max(1, Math.ceil(j.estHours / 20));
  const norm = { risk: 1e-9, agency: 1e-9, user: 1e-9 };
  const refreshNorm = () => {
    for (const j of jobs) {
      norm.risk = Math.max(norm.risk, j.pBridge * j.effect);
      norm.agency = Math.max(norm.agency, agencyEst(j));
      norm.user = Math.max(norm.user, userEst(j));
    }
  };
  refreshNorm();

  function score(j: Job, week: number): number {
    const risk = (params.wRisk * (j.pBridge * j.effect)) / norm.risk;
    // Square roots keep one very large cost from flattening every other job.
    const agency = params.wAgency * Math.sqrt(agencyEst(j) / norm.agency);
    const user = params.wUser * Math.sqrt(userEst(j) / norm.user);
    let urgency = j.stream === "safety" ? 1 : 0;
    if (j.dueDay != null) urgency += Math.max(0, 0.5 - Math.max(0, j.dueDay - week * 5) / 40);
    const stability = 0.15 * j.out.moves;
    j.out.scoreParts = { risk, agency: -agency, user: -user, urgency, stability };
    return risk - agency - user + urgency + stability;
  }

  // ------------------------------------------------------------ crew agent

  const contractorFor = (b: BridgeIn) => (b.district === "01" ? "D1-CONTRACTOR" : "D6-CONTRACTOR");
  const homeCrews = (b: BridgeIn): string[] =>
    b.district === "04"
      ? ["D6-CONTRACTOR"] // District 4 bridges routed to the D6 contractor (Assumed)
      : crews.filter((c) => c.district === b.district && !c.contractor).map((c) => c.id);
  const otherDistrictCrews = (b: BridgeIn): string[] =>
    crews.filter((c) => !c.contractor && c.district !== (b.district === "04" ? "06" : b.district)).map((c) => c.id);
  const serves = (c: CrewIn, b: BridgeIn) => c.district === b.district || (b.district === "04" && c.id === "D6-CONTRACTOR");

  function usableDays(c: CrewIn, j: Job, b: BridgeIn, from: number, to: number): number[] {
    const out: number[] = [];
    for (let i = Math.max(from, j.earliestDay); i <= to; i++) {
      if (days[i].date <= c.bookedThrough) continue;
      if (!gatePasses(j.gate, days[i].state[weatherKey(b.district)], days[i].date)) continue;
      if (j.closure !== "none" && blockedBy(b, i)) continue;
      out.push(i);
    }
    return out;
  }

  const speedDraw = new Map<string, number>();
  function speedOf(c: CrewIn, j: Job): number {
    const k = `${j.id}|${c.id}`;
    if (!speedDraw.has(k)) {
      // Lognormal noise around the crew's shrunk speed factor (SD about 0.12 on the log scale).
      const u1 = Math.max(1e-9, rng());
      const u2 = rng();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      speedDraw.set(k, c.perf.speed.est * Math.exp(0.12 * z - 0.0072));
    }
    return speedDraw.get(k)!;
  }

  function evaluate(c: CrewIn, j: Job, day: number, week: number): Resp {
    const b = bridges.get(j.bridgeId)!;
    const d = days[day];
    // 1. Skill
    if (!c.skills.includes(j.skill)) {
      return { kind: "decline", crew: c, reason: "skill", detail: `Cannot do ${j.skill} work (${c.cannotDo || "not listed"})` };
    }
    // 2. District
    let crossPenalty = 0;
    if (!serves(c, b)) {
      if (!params.crossDistrict) {
        return { kind: "decline", crew: c, reason: "district", detail: `${b.bdept} is outside ${c.districtLabel}; cross-district help is off` };
      }
      crossPenalty = ASSUMPTIONS.crossDistrictH;
    }
    // 3. Booked-through date
    if (d.date <= c.bookedThrough) {
      return { kind: "decline", crew: c, reason: "booked", detail: `Booked on other work through ${fmtDate(c.bookedThrough)}` };
    }
    // 4. Winter limit, then the weather gate on the proposed day
    const winter = WINTER_MONTHS.has(monthOf(d.date));
    if (params.enforceWinter && c.winterRestricted && j.winterWork && winter) {
      winterDeclined.add(`${c.id}|${week}`);
      return { kind: "decline", crew: c, reason: "winter", detail: c.winterRule };
    }
    const state = d.state[weatherKey(b.district)];
    if (!gatePasses(j.gate, state, d.date)) {
      const why =
        j.gate === "warm" && winter
          ? "Needs 45 °F or warmer (paint or sealer); Dec to Mar treated as too cold"
          : `${fmtDate(d.date)} is ${state}${j.gate === "dry" ? "; this work needs a dry day" : ""}`;
      return { kind: "decline", crew: c, reason: "weather", detail: why };
    }
    // 5. Hours left this week
    const weekEnd = week * 5 + 4;
    const usable = usableDays(c, j, b, day, weekEnd);
    const cap = capLeft.get(c.id)!;
    const regular = usable.reduce((s, i) => s + cap[i], 0);
    const ot = usable.length && c.contractor ? pool[week] : 0;
    const speed = speedOf(c, j);
    const cold = c.contractor && j.winterWork && winter ? ASSUMPTIONS.coldProtection : 1;
    const need = j.remaining * speed * cold;
    const travel = travelHours(position.get(c.id)!, b);
    const breakdown = (workH: number, otH: number): BidBreakdown => {
      const premium = c.contractor ? workH * ASSUMPTIONS.contractorPremium : 0;
      const pref = j.preferredCrew === c.id ? -1 : 0;
      return {
        travelH: r1(travel),
        estH: r1(j.remaining),
        speed: Math.round(speed * 100) / 100,
        workH: r1(workH),
        overtimeH: r1(otH),
        overtimePenaltyH: r1(otH * ASSUMPTIONS.overtimePenalty),
        crossDistrictH: crossPenalty,
        contractorPremiumH: r1(premium),
        preferredCrewH: pref,
        total: r1(travel + workH + otH * ASSUMPTIONS.overtimePenalty + crossPenalty + premium + pref),
      };
    };
    if (regular + ot < need) {
      const offer = regular + ot;
      if (offer >= Math.min(4, need) && j.estHours > 6 && offer > 0) {
        return {
          kind: "counter",
          crew: c,
          bid: breakdown(offer, Math.max(0, offer - regular)),
          need,
          offer,
          note: `Can give ${offer.toFixed(0)} of ${need.toFixed(0)} h this week; split the rest`,
        };
      }
      return {
        kind: "decline",
        crew: c,
        reason: "hours",
        detail: `${regular.toFixed(0)} h left this week${ot ? ` plus ${ot.toFixed(0)} h pooled overtime` : ""}, job needs ${need.toFixed(0)} h`,
      };
    }
    // 6. Closure blocked on the proposed day
    if (j.closure !== "none" && blockedBy(b, day)) {
      return { kind: "decline", crew: c, reason: "blocked", detail: `${fmtDate(d.date)}: ${blockedBy(b, day)}` };
    }
    const otUsed = Math.max(0, need - regular);
    const notes: string[] = [];
    if (crossPenalty) notes.push("cross-district, travel penalty");
    if (otUsed > 0) notes.push(`${otUsed.toFixed(0)} h overtime from the contractor pool`);
    if (cold > 1) notes.push("with cold-weather protection");
    return { kind: "bid", crew: c, bid: breakdown(need, otUsed), need, note: notes.join("; ") };
  }

  // ------------------------------------------------------------ plan, then book

  interface Plan {
    segs: { day: number; hours: number }[];
    ot: number;
    left: number;
    skipped: { rule: ConflictRule; day: number; holder: string }[];
  }

  /** Lay `hours` onto the crew's free days this week, skipping days another crew or corridor holds. */
  function plan(c: CrewIn, j: Job, from: number, week: number, hours: number): Plan {
    const b = bridges.get(j.bridgeId)!;
    const cap = capLeft.get(c.id)!;
    const out: Plan = { segs: [], ot: 0, left: hours, skipped: [] };
    let lastFree: number | null = null;
    for (const i of usableDays(c, j, b, from, week * 5 + 4)) {
      if (out.left <= 1e-6) break;
      if (j.closure !== "none") {
        const h = closureHold.get(`${b.id}|${i}`);
        if (h && h.crew !== c.id) {
          out.skipped.push({ rule: "bridge-closure", day: i, holder: h.jobId });
          continue;
        }
        const k = corridorHolder(b, i);
        if (k) {
          out.skipped.push({ rule: "corridor", day: i, holder: k.jobId });
          continue;
        }
      }
      lastFree = i;
      const h = Math.min(cap[i], out.left);
      if (h <= 0) continue;
      out.segs.push({ day: i, hours: h });
      out.left -= h;
    }
    if (out.left > 1e-6 && c.contractor && lastFree != null) {
      out.ot = Math.min(pool[week], out.left);
      out.left -= out.ot;
      if (out.ot > 0) out.segs.push({ day: lastFree, hours: out.ot });
    }
    return out;
  }

  function commit(c: CrewIn, j: Job, p: Plan, week: number, need: number) {
    const b = bridges.get(j.bridgeId)!;
    const cap = capLeft.get(c.id)!;
    let booked = 0;
    for (let k = 0; k < p.segs.length; k++) {
      const s = p.segs[k];
      const isOt = p.ot > 0 && k === p.segs.length - 1;
      if (!isOt) cap[s.day] = Math.max(0, cap[s.day] - s.hours);
      booked += s.hours;
      j.out.segments.push({ crew: c.id, day: s.day, hours: s.hours });
      if (j.closure !== "none") {
        closureHold.set(`${b.id}|${s.day}`, { crew: c.id, jobId: j.id });
        const key = `${b.corridor}|${s.day}`;
        (corridorHold.get(key) ?? corridorHold.set(key, []).get(key)!).push({ bridgeId: b.id, jobId: j.id, lat: b.lat, lon: b.lon });
      }
    }
    if (p.ot > 0) {
      pool[week] -= p.ot;
      poolLastJob[week] = j.id;
    }
    const ratio = need > 0 ? j.remaining / need : 1; // estimated hours per crew-hour
    j.remaining = Math.max(0, j.remaining - booked * ratio);
    if (j.remaining < 0.05) j.remaining = 0;
    j.out.hoursDone += booked;
    j.out.labourCost += booked * (c.contractor ? ASSUMPTIONS.contractorRate : ASSUMPTIONS.inHouseRate);
    j.out.crew = c.id;
    position.set(c.id, { lat: b.lat, lon: b.lon });
    if (j.remaining === 0) {
      j.out.status = "done";
      j.out.doneDay = Math.max(...j.out.segments.map((s) => s.day));
    } else {
      j.out.status = "partial";
    }
    return booked;
  }

  // ------------------------------------------------------------ repairs

  function addBinding(j: Job, text: string) {
    if (!j.out.binding.includes(text)) j.out.binding.push(text);
  }

  function setRepair(a: Ann, repair: TraceRepair) {
    if (a.trace && !a.trace.repair) a.trace.repair = repair;
    if (repair.path) addPath(a.job, repair.path.from, repair.path.to);
  }

  function moveTo(a: Ann | Job, week: number, toWeek: number, why: string, rule: TraceRepair["rule"], from: string | null, fromDay?: number) {
    const j = "job" in a ? a.job : a;
    const ann = "job" in a ? a : null;
    j.out.moves++;
    j.notBeforeWeek = toWeek;
    if (fromDay != null) j.earliestDay = Math.max(j.earliestDay, fromDay);
    let text: string;
    let to: string;
    if (j.out.moves >= ASSUMPTIONS.maxMoves && j.stream !== "safety") {
      j.out.status = "deferred";
      j.out.whyNot.push(`Moved ${j.out.moves} times without settling; deferred so it stops bouncing between weeks`);
      text = `Deferred: moved ${j.out.moves} times (stability limit). Last: ${why}`;
      to = "Deferred";
    } else if (toWeek >= 13) {
      text = `${why}. No week left in the quarter`;
      to = "Next quarter";
    } else {
      text = `${why}. Moved to week ${toWeek + 1}`;
      to = toWeek === week + 1 ? "Next week" : "Later week";
    }
    if (ann) setRepair(ann, { rule, text, path: from ? { from, to } : null });
    else if (from) addPath(j, from, to);
    void week;
  }

  function toApril(a: Ann, week: number, why: string, from: string) {
    const j = a.job;
    // Move to the first day after the winter window, if the quarter has one.
    const first = days.findIndex((d, i) => i > week * 5 && !WINTER_MONTHS.has(monthOf(d.date)));
    if (first >= 0) {
      j.out.moves++;
      j.notBeforeWeek = Math.floor(first / 5);
      j.earliestDay = Math.max(j.earliestDay, first);
      setRepair(a, { rule: "winter", text: `${why}. Waiting for April`, path: { from, to: "April" } });
      return;
    }
    j.out.status = "to-april";
    j.out.whyNot.push(why);
    setRepair(a, { rule: "winter", text: `${why}. Moved to April (next quarter)`, path: { from, to: "April" } });
  }

  // ------------------------------------------------------------ weekly loop

  const districtOf = (b: BridgeIn) => (b.district === "01" ? "01" : "06");
  // The layer budgets nominal hours per district and per crew type (in-house / contractor).
  const budgetFor = (d: "01" | "06", contractor: boolean) =>
    crews.filter((c) => c.district === d && c.contractor === contractor).reduce((s, c) => s + c.hoursPerWeek, 0);
  const needsContractor = (j: Job, w: number) =>
    j.skill === "structural" ||
    j.skill === "specialty" ||
    bridges.get(j.bridgeId)!.district === "04" ||
    (params.enforceWinter && j.winterWork && WINTER_MONTHS.has(monthOf(days[w * 5].date)));

  for (let w = 0; w < 13; w++) {
    // Post-flood inspections from flood days in the replay (bridges over water, scour code 0-3, 6 or U).
    for (let i = w * 5; i < w * 5 + 5; i++) {
      for (const dk of ["01", "06"] as const) {
        if (days[i].state[dk] !== "flood") continue;
        for (const b of input.bridges) {
          if (districtOf(b) !== dk || !b.overWater) continue;
          const sc = (b.scourCode ?? "").toUpperCase();
          if (!["0", "1", "2", "3", "6", "U"].includes(sc)) continue;
          if (jobs.some((x) => x.source === "post-flood" && x.bridgeId === b.id && x.createdDay != null && i - x.createdDay < 10)) continue;
          const job = makeJob(
            {
              id: `${b.id}:flood-${days[i].date}`,
              bridgeId: b.id,
              stepId: "safety-scour",
              stepTitle: "Post-flood scour check (weather replay)",
              workType: "Access and traffic control for a post-flood scour check",
              skill: "inspect",
              estHours: 6,
              gate: "any",
              winterWork: false,
              closure: "lane",
              cost: null,
              costBasis: null,
              stream: "safety",
              source: "post-flood",
              effect: 0.5,
              earliestMonth: null,
              due: days[Math.min(nDays - 1, i + 5)].date,
              preferredCrew: null,
              note: `Flood on ${fmtDate(days[i].date)} in the ${params.weatherYear} replay; scour code ${sc}`,
              simulated: false,
              assumed: true,
            },
            i,
          );
          if (job) addBinding(job, `Created by flooding on ${fmtDate(days[i].date)} (weather replay)`);
        }
      }
    }
    refreshNorm();

    const weekEnd = w * 5 + 4;
    const poolJobs = jobs.filter(
      (j) => (j.out.status === "unassigned" || j.out.status === "partial") && j.notBeforeWeek <= w && j.earliestDay <= weekEnd,
    );
    for (const j of poolJobs) j.out.score = score(j, w);
    poolJobs.sort((a, c) => c.out.score - a.out.score || a.id.localeCompare(c.id));

    // Propose: safety first, then preservation and repair shares of the nominal hours.
    const selected = new Set<Job>();
    for (const [dk, con] of [["01", false], ["01", true], ["06", false], ["06", true]] as const) {
      const budget = budgetFor(dk, con);
      const presCap = budget * params.preservationShare;
      let used = 0;
      let pres = 0;
      let other = 0;
      const mine = poolJobs.filter((j) => districtOf(bridges.get(j.bridgeId)!) === dk && needsContractor(j, w) === con);
      let cutoff: number | null = null;
      for (const j of mine) {
        const h = j.remaining;
        if (j.stream === "safety") {
          selected.add(j);
          used += h;
          continue;
        }
        if (used + h > budget * 1.1) {
          cutoff ??= j.out.score;
          continue;
        }
        if (j.stream === "preservation" ? pres + h > presCap && other < budget - presCap : other + h > budget - presCap && pres < presCap) {
          cutoff ??= j.out.score;
          continue;
        }
        selected.add(j);
        used += h;
        if (j.stream === "preservation") pres += h;
        else other += h;
      }
      // Second pass: hours one stream could not use go to the other.
      for (const j of mine) {
        if (selected.has(j) || used + j.remaining > budget * 1.1) continue;
        selected.add(j);
        used += j.remaining;
      }
      for (const j of mine) {
        if (!selected.has(j) && cutoff != null) {
          j.out.whyNot = j.out.whyNot.filter((s) => !s.startsWith("Below the week's hours budget"));
          j.out.whyNot.push(
            `Below the week's hours budget in week ${w + 1}: score ${j.out.score.toFixed(2)}, cut-off about ${cutoff.toFixed(2)} (${j.stream === "preservation" ? `${Math.round(params.preservationShare * 100)}% preservation share` : "repair share"})`,
          );
        }
      }
    }

    let anns: Ann[] = [...selected]
      .sort((a, c) => c.out.score - a.out.score || a.id.localeCompare(c.id))
      .map((j) => {
        if (j.out.firstWeek < 0) j.out.firstWeek = w;
        const b = bridges.get(j.bridgeId)!;
        const prev = j.out.crew && j.out.status === "partial" ? [j.out.crew] : [];
        const targets = prev.length ? prev : homeCrews(b);
        return {
          job: j,
          targets,
          day: Math.max(w * 5, j.earliestDay),
          triedContractor: targets.includes(contractorFor(b)),
          triedCross: false,
          conflictRetry: false,
        };
      });

    for (let round = 1; round <= params.maxRounds && anns.length; round++) {
      maxRoundUsed = Math.max(maxRoundUsed, round);
      const live: Ann[] = [];
      for (const a of anns) {
        if (a.day > weekEnd) moveTo(a.job, w, w + 1, "No day left this week", "hours", null);
        else live.push(a);
      }

      // 1-2. Announce and respond, simultaneously: every crew answers every announcement
      //      against the same snapshot of the clock. Nothing is booked in this phase.
      const answered = live.map((a) => {
        const resps = a.targets.map((id) => evaluate(crewById.get(id)!, a.job, a.day, w));
        const trace: TraceRound = {
          week: w,
          round,
          day: a.day,
          date: days[a.day].date,
          candidates: [...a.targets],
          responses: resps.map((r) => ({
            crew: r.crew.id,
            kind: r.kind,
            reason: r.kind === "decline" ? r.reason : r.kind === "counter" ? "hours" : null,
            detail: r.kind === "decline" ? r.detail : r.note || "Accepts as offered",
            bid: r.kind === "decline" ? null : r.bid,
            ...(r.kind === "counter" ? { offerH: r1(r.offer) } : {}),
            outcome: "declined",
            whyLost: r.kind === "decline" ? r.detail : null,
          })),
          winner: null,
          hoursAwarded: 0,
          repair: null,
        };
        a.trace = trace;
        a.job.out.trace.push(trace);
        for (const r of resps) {
          if (r.kind === "decline") declines[r.reason]++;
          else if (r.kind === "counter") counters++;
        }
        return { a, resps };
      });

      // 3. Resolve: award in score order; a bid that no longer fits loses on a conflict rule.
      const roundAward = new Map<string, string>(); // crew -> last job awarded this round
      const next: Ann[] = [];
      for (const { a, resps } of answered) {
        const j = a.job;
        const b = bridges.get(j.bridgeId)!;
        const tr = a.trace!;
        const respOf = (crew: string) => tr.responses.find((x) => x.crew === crew)!;
        const rank = (c: CrewIn) => c.perf.rank;
        const bids = resps
          .filter((r): r is Extract<Resp, { kind: "bid" }> => r.kind === "bid")
          .sort((x, y) => x.bid.total - y.bid.total || rank(x.crew) - rank(y.crew));
        const ctrs = resps
          .filter((r): r is Extract<Resp, { kind: "counter" }> => r.kind === "counter")
          .sort((x, y) => x.bid.total - y.bid.total || rank(x.crew) - rank(y.crew));
        let won: { crew: CrewIn; total: number } | null = null;
        let lostConflict: ConflictRule | null = null;

        const tryOne = (r: Extract<Resp, { kind: "bid" | "counter" }>, hours: number, partialOk: boolean): boolean => {
          const p = plan(r.crew, j, a.day, w, hours);
          const ok = partialOk ? hours - p.left >= Math.min(4, hours) - 1e-6 : p.left <= 1e-6;
          if (ok) {
            const booked = commit(r.crew, j, p, w, r.need);
            roundAward.set(r.crew.id, j.id);
            tr.winner = r.crew.id;
            tr.hoursAwarded = r1(booked);
            const resp = respOf(r.crew.id);
            resp.outcome = r.kind === "bid" ? "won" : "counter-won";
            resp.whyLost = null;
            if (p.skipped.length) {
              const s = p.skipped[0];
              addBinding(j, `Shifted around ${CONFLICT_LABEL[s.rule].toLowerCase()} (held by ${s.holder})`);
            }
            won = { crew: r.crew, total: r.bid.total };
            return true;
          }
          // Lost: name the rule that took the resource.
          let rule: ConflictRule = "crew-capacity";
          let holder: string | null = roundAward.get(r.crew.id) ?? null;
          if (p.skipped.length) {
            rule = p.skipped[0].rule;
            holder = p.skipped[0].holder;
          } else if (r.crew.contractor && pool[w] < poolSize && !roundAward.has(r.crew.id)) {
            rule = "contractor-pool";
            holder = poolLastJob[w];
          }
          const detail =
            rule === "crew-capacity"
              ? `${r.crew.id}'s hours this week went to ${holder ?? "an earlier award"} in the same round`
              : rule === "contractor-pool"
                ? `Pooled contractor overtime for week ${w + 1} already drawn${holder ? ` by ${holder}` : ""}`
                : rule === "bridge-closure"
                  ? `Another crew holds this bridge's closure on ${fmtDate(days[p.skipped[0].day].date)}${holder ? ` (${holder})` : ""}`
                  : `Another bridge within ${ASSUMPTIONS.corridorKm} km on ${b.corridor.split("|")[1]} holds the corridor on ${fmtDate(days[p.skipped[0].day].date)}${holder ? ` (${holder})` : ""}`;
          const resp = respOf(r.crew.id);
          resp.outcome = "lost-conflict";
          resp.whyLost = detail;
          resp.conflict = { rule, withJobId: holder, detail };
          contention.push({ week: w, round, day: a.day, rule, jobId: j.id, crew: r.crew.id, winnerJobId: holder, detail });
          lostConflict ??= rule;
          return false;
        };

        for (const r of bids) if (tryOne(r, r.need, false)) break;
        if (!won) for (const r of ctrs) if (tryOne(r, r.offer, true)) break;

        if (won) {
          const w0 = won as { crew: CrewIn; total: number };
          for (const r of [...bids, ...ctrs]) {
            const resp = respOf(r.crew.id);
            if (r.crew.id === w0.crew.id || resp.outcome === "lost-conflict") continue;
            resp.outcome = r.kind === "bid" ? "lost-bid" : "counter-lost";
            resp.whyLost =
              r.kind === "bid"
                ? `Bid ${r.bid.total.toFixed(1)} h against ${w0.crew.id}'s ${w0.total.toFixed(1)} h`
                : `Offered only ${r.offer.toFixed(0)} h; a full bid was preferred`;
          }
          const winResp = respOf(w0.crew.id);
          if (winResp.kind === "counter") {
            repairs++;
            addBinding(j, "Split across weeks: crew hours ran out");
            if (j.remaining > 0) j.notBeforeWeek = w + 1;
            setRepair(a, { rule: "hours", text: `Split accepted: ${tr.hoursAwarded} h this week, rest next week`, path: { from: "Hours short", to: "Split across weeks" } });
          }
          if (winResp.bid && winResp.bid.overtimeH > 0) addBinding(j, `Needed ${winResp.bid.overtimeH.toFixed(0)} h of pooled contractor overtime`);
          if (!serves(w0.crew, b)) addBinding(j, `Cross-district help from ${w0.crew.id}`);
          continue;
        }

        if (lostConflict) {
          // Every bid lost a conflict. Re-announce once next round, then move on a week.
          const rule = lostConflict as ConflictRule;
          repairs++;
          addBinding(j, `Lost a conflict: ${CONFLICT_LABEL[rule].toLowerCase()}`);
          if (!a.conflictRetry) {
            const nextDay = Math.min(weekEnd + 1, a.day + 1);
            setRepair(a, {
              rule,
              text: `${CONFLICT_LABEL[rule]}: re-announce from ${nextDay <= weekEnd ? fmtDate(days[nextDay].date) : "next week"}`,
              path: { from: CONFLICT_FROM[rule], to: "Re-announced" },
            });
            next.push({ ...a, day: nextDay, conflictRetry: true, trace: undefined });
          } else {
            moveTo(a, w, w + 1, CONFLICT_LABEL[rule], rule, CONFLICT_FROM[rule]);
          }
          continue;
        }

        // 4. Everyone declined: repair on the reason closest to an acceptance.
        const decl = resps.filter((r): r is Extract<Resp, { kind: "decline" }> => r.kind === "decline");
        const top = decl.reduce((m, r) => (STAGE[r.reason] > STAGE[m.reason] ? r : m), decl[0]);
        repairs++;
        const reason = top.reason;
        j.out.whyNot = j.out.whyNot.filter((s) => !s.startsWith("Last refusal"));
        j.out.whyNot.push(`Last refusal (week ${w + 1}): ${REASON_LABEL[reason]}: ${top.detail}`);
        const reannounce = (text: string, to: string, patch: Partial<Ann>) => {
          setRepair(a, { rule: reason, text, path: { from: PATH_FROM[reason], to } });
          next.push({ ...a, ...patch, trace: undefined });
        };

        if (reason === "skill") {
          const con = contractorFor(b);
          addBinding(j, `Skill: in-house crews cannot do this (${top.crew.cannotDo || "not listed"}); sent to contractor`);
          if (!a.triedContractor) reannounce(`Skill gap: send to contractor ${con}`, "Contractor", { targets: [con], triedContractor: true });
          else moveTo(a, w, w + 1, "No crew has the skill", "skill", PATH_FROM.skill);
        } else if (reason === "district") {
          addBinding(j, "Cross-district help is switched off");
          const until = Math.min(...homeCrews(b).map((id) => dayIndexOfDate(addDays(crewById.get(id)!.bookedThrough, 1))));
          moveTo(a, w, Math.max(w + 1, Math.floor(until / 5)), "Home crews busy and cross-district help is off", "district", PATH_FROM.district);
        } else if (reason === "booked") {
          const bookedCrews = decl.filter((r) => r.reason === "booked").map((r) => r.crew);
          // Wait for the first crew that could take it: the ones that declined or the home crews.
          const waitFor = [...bookedCrews, ...homeCrews(b).map((id) => crewById.get(id)!)];
          const free = Math.min(...waitFor.map((c) => dayIndexOfDate(addDays(c.bookedThrough, 1))));
          for (const c of bookedCrews) addBinding(j, `${c.id} booked through ${fmtDate(c.bookedThrough)} (Simulated calendar)`);
          const urgent = j.stream === "safety" || j.pBridge >= 0.5;
          if (urgent && !a.triedCross && params.crossDistrict && !bookedCrews.some((c) => c.contractor)) {
            const others = otherDistrictCrews(b);
            reannounce(`Home crews booked: ask ${others.join(", ")} for cross-district help`, "Cross-district crew", { targets: others, triedCross: true });
          } else if (urgent && !a.triedContractor && !bookedCrews.some((c) => c.contractor)) {
            const con = contractorFor(b);
            reannounce(`Home crews booked on safety work: offer to ${con}`, "Contractor", { targets: [con], triedContractor: true });
          } else if (free >= nDays) {
            moveTo(a, w, 13, "Crews booked past the end of the quarter", "booked", PATH_FROM.booked);
          } else {
            moveTo(a, w, Math.max(w + 1, Math.floor(free / 5)), `Wait until ${fmtDate(days[free].date)}`, "booked", PATH_FROM.booked, free);
          }
        } else if (reason === "winter") {
          const con = contractorFor(b);
          const important = j.stream === "safety" || j.effect >= 0.4 || j.pBridge * j.effect >= 0.15;
          addBinding(j, "Winter limit: in-house crews may not do deck concrete or joint work Dec 1 to Mar 31 (Simulated calendar)");
          if (important && !a.triedContractor) {
            reannounce(`Winter limit: offer to ${con} with cold-weather protection`, "Contractor", { targets: [con], triedContractor: true });
          } else {
            toApril(a, w, "In-house winter limit on deck concrete and joint work", PATH_FROM.winter);
          }
        } else if (reason === "weather") {
          if (j.gate === "warm" && WINTER_MONTHS.has(monthOf(days[a.day].date))) {
            addBinding(j, "Paint and sealers need 45 °F or warmer: Dec to Mar treated as too cold (Assumed)");
            toApril(a, w, "Too cold for paint or sealer", "Too cold to paint");
          } else {
            const nextDay = days.findIndex(
              (d, i) => i > a.day && i <= weekEnd && gatePasses(j.gate, d.state[weatherKey(b.district)], d.date),
            );
            addBinding(j, `Weather on ${fmtDate(days[a.day].date)} (replay of ${params.weatherYear})`);
            if (nextDay >= 0) {
              reannounce(`Weather: shift to ${fmtDate(days[nextDay].date)}`, "Later day", {
                day: nextDay,
                targets: decl.filter((r) => r.reason === "weather").map((r) => r.crew.id),
              });
            } else {
              moveTo(a, w, w + 1, "Weather: no workable day left this week", "weather", PATH_FROM.weather);
            }
          }
        } else if (reason === "hours") {
          const urgent = j.stream === "safety" || j.pBridge >= 0.5;
          if (urgent && !a.triedCross && params.crossDistrict && b.district !== "04") {
            const others = otherDistrictCrews(b);
            reannounce(`No hours left: ask ${others.join(", ")} for cross-district help`, "Cross-district crew", { targets: others, triedCross: true });
          } else {
            addBinding(j, "Crew hours: the week was full");
            moveTo(a, w, w + 1, "No hours left this week", "hours", PATH_FROM.hours);
          }
        } else if (reason === "blocked") {
          shiftedByEvents++;
          const nextDay = days.findIndex((_, i) => i > a.day && i <= weekEnd && !blockedBy(b, i));
          addBinding(j, `Closure blocked on ${fmtDate(days[a.day].date)}: ${blockedBy(b, a.day)}`);
          if (nextDay >= 0) {
            reannounce(`Closure blocked: shift to ${fmtDate(days[nextDay].date)}`, "Later day", {
              day: nextDay,
              targets: decl.filter((r) => r.reason === "blocked").map((r) => r.crew.id),
            });
          } else {
            moveTo(a, w, w + 1, "Closure blocked for the rest of the week", "blocked", PATH_FROM.blocked);
          }
        }
      }
      anns = next;
    }
    for (const a of anns) moveTo(a.job, w, w + 1, `Not settled after ${params.maxRounds} rounds`, "rounds", null);
  }

  // ------------------------------------------------------------ outputs

  const crewWeeks: CrewWeek[] = [];
  for (const c of crews) {
    for (let w = 0; w < 13; w++) {
      let available = 0;
      for (let i = w * 5; i < w * 5 + 5; i++) {
        available += days[i].date <= c.bookedThrough ? 0 : base.get(c.id)! * PRODUCTIVITY[days[i].state[weatherKey(c.district)]];
      }
      crewWeeks.push({ crew: c.id, week: w, available, used: 0, overtime: 0, jobs: [] });
    }
  }
  const crewIndex = new Map(crews.map((c, i) => [c.id, i]));
  const jobById = new Map(jobs.map((j) => [j.id, j]));

  const byCrewDay = new Map<string, { jobId: string; hours: number }[]>();
  for (const j of jobs) {
    for (const s of j.out.segments) {
      const k = `${s.crew}|${s.day}`;
      (byCrewDay.get(k) ?? byCrewDay.set(k, []).get(k)!).push({ jobId: j.id, hours: s.hours });
      const cw = crewWeeks[crewIndex.get(s.crew)! * 13 + Math.floor(s.day / 5)];
      cw.used += s.hours;
      if (!cw.jobs.includes(j.id)) cw.jobs.push(j.id);
    }
  }
  for (const cw of crewWeeks) cw.overtime = Math.max(0, cw.used - cw.available);

  // Crew states per day on the shared clock.
  const crewCells: CrewDayCell[][] = days.map(() => []);
  for (const c of crews) {
    let pos = { ...c.yard };
    let at: string | null = null;
    for (let i = 0; i < nDays; i++) {
      const work = byCrewDay.get(`${c.id}|${i}`) ?? [];
      if (work.length) {
        const first = jobById.get(work[0].jobId)!;
        const last = jobById.get(work[work.length - 1].jobId)!;
        const fb = bridges.get(first.bridgeId)!;
        const travel = at === fb.id ? 0 : travelHours(pos, fb);
        const lb = bridges.get(last.bridgeId)!;
        pos = { lat: lb.lat, lon: lb.lon };
        at = lb.id;
        crewCells[i].push({
          crew: c.id,
          day: i,
          state: travel >= 1 ? "travelling" : "working",
          blockedBy: null,
          jobId: first.id,
          bridgeId: fb.id,
          hours: r1(work.reduce((s, x) => s + x.hours, 0)),
          travelH: r1(travel),
        });
        continue;
      }
      let why = idleWhy.get(c.id)![i];
      if (!why && winterDeclined.has(`${c.id}|${Math.floor(i / 5)}`)) why = "winter";
      crewCells[i].push({
        crew: c.id,
        day: i,
        state: why ? "blocked" : "idle",
        blockedBy: why,
        jobId: null,
        bridgeId: null,
        hours: 0,
        travelH: 0,
      });
    }
  }

  let crewDaysLostWeather = 0;
  for (const c of crews) crewDaysLostWeather += idleWhy.get(c.id)!.filter((x) => x === "weather").length;

  const outJobs = jobs.map((j) => {
    const o = j.out;
    const b = bridges.get(j.bridgeId)!;
    const share = o.estHours > 0 ? (o.estHours - j.remaining) / o.estHours : 0;
    o.riskReduced = j.pBridge * j.effect * share;
    const closureDays = new Set(o.segments.map((s) => s.day)).size;
    o.userCost = (o.userCostPerDay ?? 0) * closureDays;
    o.startDay = o.segments.length ? Math.min(...o.segments.map((s) => s.day)) : null;
    o.endDay = o.segments.length ? Math.max(...o.segments.map((s) => s.day)) : null;
    if (o.status === "unassigned" && !o.whyNot.length) o.whyNot.push("Not reached: higher-scoring work filled the quarter");
    if (o.status === "unassigned" && j.notBeforeWeek >= 13 && o.trace.length) o.whyNot.push("Moved past the end of the quarter");
    if (b.flags.length) for (const f of b.flags) if (!o.binding.includes(f)) o.binding.push(`Data fix: ${f}`);
    o.decidedBy = decide(o);
    return o;
  });

  const count = (s: JobOut["status"]) => outJobs.filter((j) => j.status === s).length;
  const kpis: Kpis = {
    jobsDone: count("done"),
    jobsPartial: count("partial"),
    jobsUnassigned: count("unassigned"),
    jobsCapital: count("capital"),
    jobsToApril: count("to-april"),
    jobsDeferred: count("deferred"),
    jobsTotal: outJobs.length,
    hoursUsed: crewWeeks.reduce((s, c) => s + c.used, 0),
    hoursAvailable: crewWeeks.reduce((s, c) => s + c.available, 0),
    crewDaysLostWeather,
    jobDaysShiftedEvents: shiftedByEvents,
    riskReduced: outJobs.reduce((s, j) => s + j.riskReduced, 0),
    userCost: outJobs.reduce((s, j) => s + j.userCost, 0),
    agencyCostPriced: outJobs.filter((j) => j.status === "done").reduce((s, j) => s + (j.agencyCost ?? 0), 0),
    labourCost: outJobs.reduce((s, j) => s + j.labourCost, 0),
    declines,
    counters,
    repairs,
    maxRoundUsed,
    flaggedBridges: input.bridges.filter((b) => b.flags.length).length,
    contention: contention.length,
    delegated: outJobs.filter((j) => j.crew != null).length,
  };

  const pattern = buildPattern(crews, days, outJobs, crewCells, contention, declines);
  return { params, days, weeks, crewWeeks, crewCells, jobs: outJobs, kpis, pattern, ms: Date.now() - t0 };
}

// ---------------------------------------------------------------- decision pattern

/** The rule that settled who (if anyone) got the job. */
function decide(o: JobOut): DecidingRule {
  const t = o.trace;
  if (!t.length) return "not-offered";
  const wi = t.findIndex((r) => r.winner != null);
  const lastRepairBefore = (end: number): DecidingRule | null => {
    for (let i = end - 1; i >= 0; i--) {
      const rule = t[i].repair?.rule;
      if (rule && rule !== "rounds" && rule !== "budget") return rule;
    }
    return null;
  };
  if (wi >= 0) {
    const win = t[wi];
    const prior = lastRepairBefore(wi);
    if (prior) return prior;
    const conflict = win.responses.find((r) => r.outcome === "lost-conflict")?.conflict?.rule;
    if (conflict) return conflict;
    if (win.responses.find((r) => r.crew === win.winner)?.kind === "counter") return "split";
    return win.responses.filter((r) => r.kind !== "decline").length > 1 ? "lowest-bid" : "only-bid";
  }
  const last = lastRepairBefore(t.length);
  if (last) return last;
  const lastRound = t[t.length - 1];
  const decl = lastRound.responses.filter((r) => r.reason);
  return (decl[decl.length - 1]?.reason as DeclineReason | undefined) ?? "not-offered";
}

function buildPattern(
  crews: CrewIn[],
  days: SimResult["days"],
  jobs: JobOut[],
  cells: CrewDayCell[][],
  contention: ContentionEvent[],
  declines: Record<DeclineReason, number>,
): DecisionPattern {
  const decided = new Map<DecidingRule, number>();
  for (const j of jobs) decided.set(j.decidedBy, (decided.get(j.decidedBy) ?? 0) + 1);
  const decidedBy = [...decided.entries()].map(([rule, n]) => ({ rule, jobs: n })).sort((a, b) => b.jobs - a.jobs);

  const workTypes = [...new Set(jobs.map((j) => j.skill))] as WorkType[];
  const cellMap = new Map<string, MatrixCell>();
  const cellOf = (crew: string, wt: WorkType) => {
    const k = `${crew}|${wt}`;
    let c = cellMap.get(k);
    if (!c) {
      c = { crew, workType: wt, offered: 0, bids: 0, counters: 0, won: 0, declines: { skill: 0, district: 0, booked: 0, winter: 0, weather: 0, hours: 0, blocked: 0 } };
      cellMap.set(k, c);
    }
    return c;
  };
  for (const c of crews) for (const wt of workTypes) cellOf(c.id, wt);
  const pathCount = new Map<string, number>();
  for (const j of jobs) {
    for (const r of j.trace) {
      for (const x of r.responses as TraceResponse[]) {
        const c = cellOf(x.crew, j.skill);
        c.offered++;
        if (x.kind === "bid") c.bids++;
        else if (x.kind === "counter") c.counters++;
        else if (x.reason) c.declines[x.reason]++;
        if (x.outcome === "won" || x.outcome === "counter-won") c.won++;
      }
    }
    for (const p of j.paths) {
      const k = `${p.from}\u0000${p.to}`;
      pathCount.set(k, (pathCount.get(k) ?? 0) + 1);
    }
  }
  const paths = [...pathCount.entries()]
    .map(([k, count]) => {
      const [from, to] = k.split("\u0000");
      return { from, to, count };
    })
    .sort((a, b) => b.count - a.count);

  const pdays: ParallelDay[] = cells.map((row, i) => ({
    day: i,
    date: days[i].date,
    working: row.filter((c) => c.state === "working").length,
    travelling: row.filter((c) => c.state === "travelling").length,
    idle: row.filter((c) => c.state === "idle").length,
    blocked: row.filter((c) => c.state === "blocked").length,
  }));
  const active = pdays.map((d) => d.working + d.travelling);
  const idleCrewDays = pdays.reduce((s, d) => s + d.idle + d.blocked, 0);
  const peakActive = Math.max(0, ...active);
  const meanActive = active.length ? Math.round((active.reduce((s, x) => s + x, 0) / active.length) * 10) / 10 : 0;

  const byRule: Record<ConflictRule, number> = { "bridge-closure": 0, corridor: 0, "contractor-pool": 0, "crew-capacity": 0 };
  for (const e of contention) byRule[e.rule]++;

  const isCon = (c: string | null) => c != null && c.includes("CONTRACTOR");
  const has = (j: JobOut, reason: DeclineReason) => j.trace.some((r) => r.responses.some((x) => x.reason === reason && x.kind === "decline"));
  const skillJobs = jobs.filter((j) => has(j, "skill"));
  const winterJobs = jobs.filter((j) => has(j, "winter"));
  const tookPath = (j: JobOut, from: string, to: string) => j.paths.some((p) => p.from === from && p.to === to);

  return {
    decidedBy,
    declines: { ...declines },
    matrix: { crews: crews.map((c) => c.id), workTypes, cells: [...cellMap.values()] },
    paths,
    parallel: { days: pdays, idleCrewDays, peakActive, meanActive },
    contention: { total: contention.length, byRule, events: contention.slice(0, 300) },
    summary: {
      jobsTotal: jobs.length,
      jobsDelegated: jobs.filter((j) => j.crew != null).length,
      jobsDone: jobs.filter((j) => j.status === "done").length,
      skillDeclineJobs: skillJobs.length,
      skillDeclineToContractor: skillJobs.filter((j) => isCon(j.crew)).length,
      winterJobs: winterJobs.length,
      winterToApril: jobs.filter((j) => tookPath(j, "Winter limit", "April")).length,
      winterToContractor: winterJobs.filter((j) => isCon(j.crew)).length,
      bookedToCrossDistrict: jobs.filter((j) => tookPath(j, "Home crews booked", "Cross-district crew")).length,
      topRule: decidedBy[0]?.rule ?? null,
      topRuleJobs: decidedBy[0]?.jobs ?? 0,
      idleCrewDays,
      crewDays: crews.length * days.length,
      peakActive,
      meanActive,
      contentionEvents: contention.length,
    },
    simulated: true,
  };
}

function monthName(m: number) {
  return ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1];
}

export const DEFAULT_PARAMS: SimParams = {
  quarterStart: "2027-01-04",
  weatherYear: 2015,
  wRisk: 1,
  wAgency: 0.3,
  wUser: 0.3,
  preservationShare: 0.3,
  crossDistrict: false,
  contractorOvertime: true,
  enforceWinter: true,
  maxRounds: 5,
  seed: 42,
  events: [],
};

/** Preset event: St. Patrick's Day parade route through South Boston, 300 m buffer (Assumed). */
export function stPatricksPreset(quarterStart: string): EventSpot {
  const y = Number(quarterStart.slice(0, 4));
  // Parade is the Sunday before 17 March; block the Friday before to the Tuesday after for set-up and clean-up.
  const mar17 = new Date(Date.UTC(y, 2, 17));
  const sunday = new Date(mar17.getTime() - ((mar17.getUTCDay() + 7) % 7 || 7) * 86_400_000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return {
    id: "preset-st-patricks",
    name: "St. Patrick's Day parade, South Boston",
    lat: 42.3385,
    lon: -71.047,
    radiusM: 300,
    start: iso(new Date(sunday.getTime() - 2 * 86_400_000)),
    end: iso(new Date(sunday.getTime() + 2 * 86_400_000)),
    route: [
      [-71.0569, 42.3427], // Broadway station
      [-71.0497, 42.3389], // West Broadway
      [-71.0425, 42.3363], // East Broadway
      [-71.0357, 42.3353], // City Point
      [-71.0389, 42.3318], // East 4th / Farragut
      [-71.0479, 42.3332], // Dorchester St
    ],
  };
}
