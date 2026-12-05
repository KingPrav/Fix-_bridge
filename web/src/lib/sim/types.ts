import type {
  CrewDayCell,
  DecisionPattern,
  DecidingRule,
  DeclineReason,
  TraceRound,
} from "@/lib/workflows/dispatch-types";

// Shared types for the dispatch simulation. Plain, serialisable data only:
// SimInput crosses the server -> client boundary and SimResult comes back from the worker.

export type DistrictCode = "01" | "04" | "06";

/** What a crew is able to do. Parsed from CAN_DO / CANNOT_DO (Simulated). */
export type Skill =
  | "drains" // drains, sweeping, deck washing
  | "joints"
  | "deck" // deck patching, crack sealing
  | "railing"
  | "bearings" // cleaning and lubricating only
  | "signs"
  | "upkeep" // graffiti, vegetation, debris, spot paint (Assumed in-house)
  | "inspect" // access and traffic control for the inspection team (Assumed)
  | "structural" // steel, bearing reset/replace, concrete member repair, shoring, scour
  | "specialty"; // sealers, coatings, overlays: no crew listed, contract work (Assumed)

/** Weather gate: which day states a job can be worked in. */
export type Gate = "any" | "dry" | "warm";

export type Closure = "none" | "lane" | "full";

export type Stream = "safety" | "preservation" | "repair";

export type JobSource =
  | "work-order" // simulated_work_orders (Simulated)
  | "treatment" // element CS2-CS4 treatment matrix
  | "preservation" // cyclical preservation (Assumed cycle stagger)
  | "inspection" // NBI inspection due in the quarter
  | "post-flood"; // created by a flood day in the weather replay

export interface CrewIn {
  id: string;
  district: DistrictCode; // home district
  districtLabel: string;
  size: number;
  hoursPerWeek: number;
  canDo: string;
  cannotDo: string;
  winterRule: string;
  /** In-house crews may not do deck concrete or joint work Dec 1 - Mar 31. */
  winterRestricted: boolean;
  contractor: boolean;
  skills: Skill[];
  bookedThrough: string; // ISO date
  yard: { lat: number; lon: number }; // Assumed: centroid of the district's bridges
  assumed: string | null; // why this row is assumed, if it is
  /** Shrunk performance from closed work orders (Simulated). */
  perf: {
    orders: number;
    speed: Interval; // actual / estimated hours (lower is faster)
    onTime: Interval; // share closed within the category target
    emergencyDays: Interval; // days to close an emergency order
    rank: number; // 1 = best composite
  };
}

export interface Interval {
  raw: number | null;
  est: number; // shrunk toward the group mean
  lo: number;
  hi: number;
}

export interface BridgeIn {
  id: string;
  bdept: string;
  name: string; // facility carried
  town: string;
  district: DistrictCode;
  cluster: string;
  county: number | null;
  lat: number;
  lon: number;
  adt: number | null; // null when 0 / missing (flagged)
  detourKm: number | null; // null when 0 or 199 (flagged, district median used)
  lanes: number;
  probability: number | null;
  lowestRating: number | null;
  deck: number | null;
  overWater: boolean;
  scourCode: string | null;
  nextInspectionDue: string | null;
  flags: string[]; // data fixes shown in the UI
  /** Route + district: the corridor rule allows one lane closure per corridor per day (Assumed). */
  corridor: string;
  truckPct: number | null; // Item 109
  functionalClass: string | null; // Item 26
  trafficDirection: number | null; // Item 102
}

export interface JobIn {
  id: string;
  bridgeId: string;
  /** Workflow step this job carries out (e.g. "exec-inhouse"). */
  stepId: string;
  stepTitle: string;
  workType: string;
  skill: Skill;
  estHours: number;
  gate: Gate;
  /** In-house winter limit (deck concrete or joint work). */
  winterWork: boolean;
  closure: Closure;
  cost: number | null; // priced from MassDOT bid items, else null ("unpriced")
  costBasis: string | null;
  stream: Stream;
  source: JobSource;
  /** Risk reduction per unit of probability, 0..1 (Assumed effectiveness). */
  effect: number;
  /** Earliest month (1-12) the job can start in the quarter's year, e.g. 3 for spring flushing. */
  earliestMonth: number | null;
  /** Inspection due date, if any. */
  due: string | null;
  preferredCrew: string | null; // crew named on the work order (Simulated)
  note: string | null;
  simulated: boolean;
  assumed: boolean;
}

export interface StormIn {
  id: string;
  year: number;
  month: number; // 1-12
  day: number;
  endMonth: number;
  endDay: number;
  type: string;
  zone: string;
  districts: DistrictCode[]; // districts whose counties it touches
  lat: number | null;
  lon: number | null;
  damage: string;
}

export interface SimInput {
  crews: CrewIn[];
  bridges: BridgeIn[];
  jobs: JobIn[];
  storms: StormIn[];
  stormYears: number[];
  generated: { workOrders: number; treatments: number; preservation: number; inspections: number };
}

// ---------------------------------------------------------------- parameters

export interface EventSpot {
  id: string;
  name: string;
  lat: number;
  lon: number;
  radiusM: number;
  start: string; // ISO
  end: string; // ISO inclusive
  /** Optional route (lon, lat) buffered by radiusM instead of a circle. */
  route?: [number, number][];
}

export interface SimParams {
  quarterStart: string; // ISO Monday
  weatherYear: number;
  wRisk: number; // 0..1
  wAgency: number;
  wUser: number;
  preservationShare: number; // 0..0.6
  crossDistrict: boolean;
  contractorOvertime: boolean;
  enforceWinter: boolean;
  maxRounds: number; // 1..5
  seed: number;
  events: EventSpot[];
}

// ---------------------------------------------------------------- results

export type DayState = "workable" | "cold" | "wet" | "snow" | "flood";

export type Reason = DeclineReason;

export interface Day {
  date: string;
  week: number;
  weekday: number; // 1 = Mon ... 5 = Fri
  state: Record<"01" | "06", DayState>;
  stormIds: string[];
  holiday: { name: string; counties: number[] | null } | null; // null counties = statewide
}

export interface Segment {
  crew: string;
  day: number; // index into days
  hours: number;
}

export type JobStatus = "done" | "partial" | "to-april" | "deferred" | "capital" | "unassigned";

export interface JobOut {
  id: string;
  bridgeId: string;
  stepId: string;
  stepTitle: string;
  workType: string;
  skill: Skill;
  stream: Stream;
  source: JobSource;
  closure: Closure;
  estHours: number;
  hoursDone: number;
  crew: string | null;
  status: JobStatus;
  segments: Segment[];
  doneDay: number | null;
  firstWeek: number; // week first announced
  moves: number;
  score: number;
  scoreParts: { risk: number; agency: number; user: number; urgency: number; stability: number };
  riskReduced: number;
  agencyCost: number | null;
  labourCost: number;
  userCostPerDay: number | null;
  userCost: number;
  binding: string[]; // plain-language limits that shaped this job
  whyNot: string[]; // for jobs not done: what stopped them
  simulated: boolean;
  assumed: boolean;
  note: string | null;
  createdDay: number | null; // post-flood jobs
  startDay: number | null;
  endDay: number | null;
  /** Every announcement round for this job: candidates, responses, winner, repair. */
  trace: TraceRound[];
  decidedBy: DecidingRule;
  /** Delegation paths this job took, e.g. "Skill decline -> Contractor". */
  paths: { from: string; to: string }[];
}


export interface CrewWeek {
  crew: string;
  week: number;
  available: number; // hours after weather
  used: number;
  overtime: number;
  jobs: string[];
}

export interface Kpis {
  jobsDone: number;
  jobsPartial: number;
  jobsUnassigned: number;
  jobsCapital: number;
  jobsToApril: number;
  jobsDeferred: number;
  jobsTotal: number;
  hoursUsed: number;
  hoursAvailable: number;
  crewDaysLostWeather: number;
  jobDaysShiftedEvents: number;
  riskReduced: number;
  userCost: number;
  agencyCostPriced: number;
  labourCost: number;
  declines: Record<Reason, number>;
  counters: number;
  repairs: number;
  maxRoundUsed: number;
  flaggedBridges: number;
  contention: number;
  delegated: number;
}

export interface SimResult {
  params: SimParams;
  days: Day[];
  weeks: { index: number; start: string; end: string }[];
  crewWeeks: CrewWeek[];
  crewCells: CrewDayCell[][]; // [day][crew], same crew order as input.crews
  jobs: JobOut[];
  kpis: Kpis;
  pattern: DecisionPattern;
  ms: number;
}

export { DECLINE_LABEL as REASON_LABEL } from "@/lib/workflows/dispatch-types";

export const STATE_LABEL: Record<DayState, string> = {
  workable: "Workable",
  cold: "Cold",
  wet: "Wet or windy",
  snow: "Snow or ice",
  flood: "Flooding",
};

/** Assumed productivity factors (Moselhi/El-Rayes style; wet 0.6, snow 0). */
export const PRODUCTIVITY: Record<DayState, number> = {
  workable: 1,
  cold: 0.8,
  wet: 0.6,
  snow: 0,
  flood: 0,
};
