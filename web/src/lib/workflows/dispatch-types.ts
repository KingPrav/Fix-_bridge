// Contract for the dispatch run (Simulated): the per-job decision trace, the
// per-day crew states and the run-level DecisionPattern. Plain serialisable
// data. Additive changes only once published: UI agents build against this.

/** Why a crew agent declined (first failing rule, in this order). */
export type DeclineReason = "skill" | "district" | "booked" | "winter" | "weather" | "hours" | "blocked";

export const DECLINE_ORDER: DeclineReason[] = ["skill", "district", "booked", "winter", "weather", "hours", "blocked"];

export const DECLINE_LABEL: Record<DeclineReason, string> = {
  skill: "Not in crew's skills",
  district: "Outside home district",
  booked: "Booked on other work",
  winter: "Winter limit (Dec 1 to Mar 31)",
  weather: "Weather on the proposed day",
  hours: "No hours left this week",
  blocked: "Closure blocked that day",
};

/** Conflicts the decision layer resolves when several crews' bids land in the same round. */
export type ConflictRule = "bridge-closure" | "corridor" | "contractor-pool" | "crew-capacity";

export const CONFLICT_LABEL: Record<ConflictRule, string> = {
  "bridge-closure": "One crew per bridge closure per day",
  corridor: "Corridor rule: one lane closure per route per day",
  "contractor-pool": "Shared contractor overtime pool",
  "crew-capacity": "Crew already awarded those hours this round",
};

/** The rule that settled a job's delegation (its last decisive event). */
export type DecidingRule = DeclineReason | ConflictRule | "lowest-bid" | "only-bid" | "split" | "not-offered";

export const DECIDING_LABEL: Record<DecidingRule, string> = {
  ...DECLINE_LABEL,
  ...CONFLICT_LABEL,
  "lowest-bid": "Lowest of several bids",
  "only-bid": "Only crew that bid",
  split: "Split across weeks (counter-offer)",
  "not-offered": "Not offered: below the week's hours budget",
};

/** Work type = the skill a job needs. */
export type WorkType =
  | "drains"
  | "joints"
  | "deck"
  | "railing"
  | "bearings"
  | "signs"
  | "upkeep"
  | "inspect"
  | "structural"
  | "specialty";

export const WORK_TYPE_LABEL: Record<WorkType, string> = {
  drains: "Drains and washing",
  joints: "Joints",
  deck: "Deck patching and sealing",
  railing: "Railing",
  bearings: "Bearing cleaning",
  signs: "Signs",
  upkeep: "Upkeep (debris, graffiti, vegetation)",
  inspect: "Inspection access and traffic control",
  structural: "Structural and scour (contract)",
  specialty: "Sealers and coatings (contract)",
};

// ------------------------------------------------------------------ trace

/** A crew's bid in crew-hour equivalents (lower wins). */
export interface BidBreakdown {
  travelH: number; // from the crew's current site, straight line × 1.3 at 40 km/h (Assumed)
  estH: number; // remaining estimated hours
  speed: number; // crew speed factor (actual / estimated, shrunk; Simulated)
  workH: number; // estH × speed (× cold protection for contractors in winter)
  overtimeH: number; // hours beyond regular capacity this week
  overtimePenaltyH: number; // overtimeH × 0.5
  crossDistrictH: number; // 2 h when working outside the home district
  contractorPremiumH: number; // workH × 0.25 for contractors
  preferredCrewH: number; // -1 h when the work order names this crew
  total: number;
}

export type ResponseKind = "bid" | "counter" | "decline";

export type ResponseOutcome =
  | "won" // awarded
  | "lost-bid" // a lower bid won
  | "lost-conflict" // lost to a conflict rule against another job this round
  | "declined"
  | "counter-won" // split accepted
  | "counter-lost"; // another response was preferred

export interface TraceResponse {
  crew: string;
  kind: ResponseKind;
  reason: DeclineReason | null; // decline reason, "hours" for counters
  detail: string;
  bid: BidBreakdown | null; // bids and counters
  offerH?: number; // counters: hours offered this week
  outcome: ResponseOutcome;
  /** Why this response did not win, in plain words (null for the winner). */
  whyLost: string | null;
  conflict?: { rule: ConflictRule; withJobId: string | null; detail: string };
}

export interface TraceRepair {
  rule: DeclineReason | ConflictRule | "rounds" | "budget";
  text: string;
  /** Delegation path this repair takes, e.g. skill -> contractor. */
  path: { from: string; to: string } | null;
}

export interface TraceRound {
  week: number; // 0-based
  round: number; // 1-based
  day: number; // index into days
  date: string; // ISO
  candidates: string[]; // crews the job was announced to
  responses: TraceResponse[];
  winner: string | null;
  hoursAwarded: number;
  repair: TraceRepair | null;
}

export interface JobTrace {
  jobId: string;
  rounds: TraceRound[];
  decidedBy: DecidingRule;
}

// ------------------------------------------------------------------ crews per day

export type CrewDayState = "working" | "travelling" | "idle" | "blocked";
export type BlockedBy = "booked" | "weather" | "holiday" | "winter";

export const BLOCKED_LABEL: Record<BlockedBy, string> = {
  booked: "Booked on other work",
  weather: "Weather",
  holiday: "Holiday",
  winter: "Winter limit",
};

export interface CrewDayCell {
  crew: string;
  day: number;
  state: CrewDayState;
  blockedBy: BlockedBy | null;
  jobId: string | null;
  bridgeId: string | null;
  hours: number;
  travelH: number;
}

// ------------------------------------------------------------------ pattern

export interface MatrixCell {
  crew: string;
  workType: WorkType;
  offered: number; // announcements to this crew
  bids: number;
  counters: number;
  won: number; // awards (bids + accepted counters)
  declines: Record<DeclineReason, number>;
}

export interface DelegationPath {
  from: string; // e.g. "Skill decline", "Winter limit", "Home crews booked"
  to: string; // e.g. "Contractor", "April", "Cross-district crew", "Next week"
  count: number; // jobs that took the path at least once
}

export interface ParallelDay {
  day: number;
  date: string;
  working: number;
  travelling: number;
  idle: number;
  blocked: number;
}

export interface ContentionEvent {
  week: number;
  round: number;
  day: number;
  rule: ConflictRule;
  jobId: string; // the job that lost
  crew: string;
  winnerJobId: string | null; // the job that held the resource
  detail: string;
}

export interface PatternSummaryInputs {
  jobsTotal: number;
  jobsDelegated: number; // got a crew
  jobsDone: number;
  skillDeclineJobs: number; // jobs with at least one skill decline
  skillDeclineToContractor: number; // of those, won by a contractor
  winterJobs: number; // jobs with at least one winter decline
  winterToApril: number;
  winterToContractor: number;
  bookedToCrossDistrict: number;
  topRule: DecidingRule | null;
  topRuleJobs: number;
  idleCrewDays: number;
  crewDays: number; // crew-days in the quarter (crews × work days)
  peakActive: number; // most crews working the same day
  meanActive: number;
  contentionEvents: number;
}

export interface DecisionPattern {
  /** Jobs per deciding rule, most frequent first. */
  decidedBy: { rule: DecidingRule; jobs: number }[];
  /** Declines per reason across all responses. */
  declines: Record<DeclineReason, number>;
  matrix: { crews: string[]; workTypes: WorkType[]; cells: MatrixCell[] };
  paths: DelegationPath[];
  parallel: { days: ParallelDay[]; idleCrewDays: number; peakActive: number; meanActive: number };
  contention: { total: number; byRule: Record<ConflictRule, number>; events: ContentionEvent[] };
  summary: PatternSummaryInputs;
  /** Everything here comes from the simulation. */
  simulated: true;
}
