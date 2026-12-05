// Compact view of a dispatch run for the browser. Pure: used on the server for the
// default run and in the Web Worker for re-runs. The full trace per job stays out of
// the page payload; it is fetched (default run) or kept in memory (re-runs) on demand.
import type { BridgeIn, CrewIn, DayState, JobOut, JobStatus, Kpis, SimInput, SimParams, SimResult } from "@/lib/sim/types";
import type { BlockedBy, CrewDayState, DecidingRule, DecisionPattern, TraceRound } from "./dispatch-types";

export interface ViewCrew {
  id: string;
  district: string;
  contractor: boolean;
  assumed: string | null;
  hoursPerWeek: number;
  bookedThrough: string;
  used: number; // crew-hours booked in the quarter
  available: number; // crew-hours after bookings and weather
}

export interface ViewDay {
  date: string;
  week: number;
  holiday: string | null;
  weather: { "01": DayState; "06": DayState };
}

export interface ViewJob {
  id: string;
  bridgeId: string;
  bdept: string;
  bridgeName: string;
  town: string;
  workType: string;
  skill: JobOut["skill"];
  stream: JobOut["stream"];
  source: JobOut["source"];
  closure: JobOut["closure"];
  stepId: string;
  crew: string | null;
  status: JobStatus;
  startDay: number | null;
  endDay: number | null;
  estHours: number;
  hoursDone: number;
  decidedBy: DecidingRule;
  rounds: number;
  why: string | null; // last reason it was not done, if any
  simulated: boolean;
  assumed: boolean;
}

/** One crew-day: state, blocked reason, job index into jobs (or -1), hours, travel hours. */
export type ViewCell = [CrewDayState, BlockedBy | null, number, number, number];

export interface DispatchView {
  params: SimParams;
  stormYears: number[];
  days: ViewDay[];
  crews: ViewCrew[];
  jobs: ViewJob[];
  cells: ViewCell[][]; // [day][crew]
  kpis: Kpis;
  pattern: DecisionPattern;
  ms: number;
}

export interface JobDetail {
  id: string;
  trace: TraceRound[];
  binding: string[];
  whyNot: string[];
  paths: { from: string; to: string }[];
  decidedBy: DecidingRule;
  score: number;
  userCostPerDay: number | null;
}

export function jobDetail(j: JobOut): JobDetail {
  return {
    id: j.id,
    trace: j.trace,
    binding: j.binding,
    whyNot: j.whyNot,
    paths: j.paths,
    decidedBy: j.decidedBy,
    score: j.score,
    userCostPerDay: j.userCostPerDay,
  };
}

function viewCrew(c: CrewIn, r: SimResult): ViewCrew {
  const weeks = r.crewWeeks.filter((w) => w.crew === c.id);
  return {
    id: c.id,
    district: c.district,
    contractor: c.contractor,
    assumed: c.assumed,
    hoursPerWeek: c.hoursPerWeek,
    bookedThrough: c.bookedThrough,
    used: Math.round(weeks.reduce((s, w) => s + w.used, 0)),
    available: Math.round(weeks.reduce((s, w) => s + w.available, 0)),
  };
}

export function toView(input: Pick<SimInput, "crews" | "bridges" | "stormYears">, r: SimResult): DispatchView {
  const bridges = new Map<string, BridgeIn>(input.bridges.map((b) => [b.id, b]));
  const jobs: ViewJob[] = r.jobs.map((j) => {
    const b = bridges.get(j.bridgeId);
    return {
      id: j.id,
      bridgeId: j.bridgeId,
      bdept: b?.bdept ?? j.bridgeId,
      bridgeName: b?.name ?? "",
      town: b?.town ?? "",
      workType: j.workType,
      skill: j.skill,
      stream: j.stream,
      source: j.source,
      closure: j.closure,
      stepId: j.stepId,
      crew: j.crew,
      status: j.status,
      startDay: j.startDay,
      endDay: j.endDay,
      estHours: j.estHours,
      hoursDone: Math.round(j.hoursDone * 10) / 10,
      decidedBy: j.decidedBy,
      rounds: j.trace.length,
      why: j.status === "done" ? null : (j.whyNot[j.whyNot.length - 1] ?? null),
      simulated: j.simulated,
      assumed: j.assumed,
    };
  });
  const idx = new Map(jobs.map((j, i) => [j.id, i]));
  return {
    params: r.params,
    stormYears: input.stormYears,
    days: r.days.map((d) => ({ date: d.date, week: d.week, holiday: d.holiday?.name ?? null, weather: d.state })),
    crews: input.crews.map((c) => viewCrew(c, r)),
    jobs,
    cells: r.crewCells.map((row) => row.map((c) => [c.state, c.blockedBy, c.jobId ? (idx.get(c.jobId) ?? -1) : -1, c.hours, c.travelH])),
    kpis: r.kpis,
    // Keep the page payload small: the first 60 contention events are enough to show.
    pattern: { ...r.pattern, contention: { ...r.pattern.contention, events: r.pattern.contention.events.slice(0, 60) } },
    ms: r.ms,
  };
}

// ------------------------------------------------------------------ shared text

export const STATUS_LABEL: Record<JobStatus, string> = {
  done: "Done",
  partial: "Part done",
  "to-april": "Moved to April",
  deferred: "Deferred",
  capital: "Capital list",
  unassigned: "Not reached",
};

export function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

export function dayRange(days: { date: string }[], start: number | null, end: number | null): string {
  if (start == null) return "Not scheduled";
  if (end == null || end === start) return fmtDay(days[start].date);
  return `${fmtDay(days[start].date)} to ${fmtDay(days[end].date)}`;
}

/** The /live closure the 3D work-zone view understands, or null when lanes stay open. */
export function liveHref(bridgeId: string, closure: JobOut["closure"]): string | null {
  if (closure === "none") return null;
  return `/live/${encodeURIComponent(bridgeId)}?closure=${closure === "full" ? "full" : "one-lane"}&day=weekday`;
}
