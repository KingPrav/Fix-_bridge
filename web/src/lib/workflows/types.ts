// Workflow model: the next concrete steps a MassDOT district bridge team takes
// on one bridge. Built by a deterministic rule engine (rules.ts + build.ts):
// same bridge data and same as-of date give the same steps. No LLM.
import type { ActionBand } from "@/lib/actions";
import type { Cluster, Condition } from "@/lib/types";
import type { Skill as SimSkill } from "@/lib/sim/types";

export const STAGES = [
  "safety",
  "inspection",
  "scope",
  "traffic",
  "resourcing",
  "procurement",
  "execute",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  safety: "Safety now",
  inspection: "Inspection",
  scope: "Scope",
  traffic: "Traffic control",
  resourcing: "Resourcing",
  procurement: "Procurement",
  execute: "Execute and close out",
};

export type OwnerRole =
  | "District Bridge Engineer"
  | "Bridge Inspection team"
  | "Crew"
  | "Contractor"
  | "Traffic/Permits";

export interface Owner {
  role: OwnerRole;
  /** "District Bridge Engineer", "Crew D6-BRG2", "Contractor D6-CONTRACTOR". */
  label: string;
  crewId?: string;
  simulated?: boolean; // owner comes from simulated_crews_calendar
  assumed?: boolean; // crew not in the calendar, or district has no crew
}

export type BlockCode =
  | "winter"
  | "crew-booked"
  | "contractor-booked"
  | "season"
  | "no-report"
  | "data-gap";

export const BLOCK_LABEL: Record<BlockCode, string> = {
  winter: "Winter restriction",
  "crew-booked": "Crew booked",
  "contractor-booked": "Contractor booked",
  season: "Season limit",
  "no-report": "No report on file",
  "data-gap": "Data gap",
};

export type StepStatus =
  | { kind: "ready" }
  | { kind: "blocked"; code: BlockCode; text: string; until?: string }
  | { kind: "waiting"; on: string; text: string }
  | { kind: "done"; text: string };

export type StatusKind = StepStatus["kind"];

export interface Due {
  /** ISO date the step should start or be done by; null when it waits on another step. */
  date: string | null;
  /** End of a work window, ISO. */
  end?: string | null;
  /** Plain words: "Now", "By Jan 4, 2027", "Apr 1 to Apr 7, 2027", "After step scope-inhouse". */
  text: string;
  overdue?: boolean;
  /** The date is a working default, not a rule. */
  assumed?: boolean;
}

export type SourceKind = "data" | "rule" | "report" | "simulated";

export interface Source {
  label: string;
  kind: SourceKind;
  /** File, table or column, with page or section when known. */
  ref: string;
  href?: string;
  assumed?: boolean;
}

export interface StepItem {
  label: string;
  qty?: string;
  cost?: number | null; // USD; null = unpriced
  note?: string;
  done?: boolean;
}

export type StepTag = "Simulated" | "Assumed" | "Overdue";

/**
 * Crew work a step hands to the dispatch simulation: one sim job per entry.
 * Steps owned by people (engineer, inspection team, traffic/permits) have none.
 */
export interface CrewWork {
  /** Unique within the bridge, e.g. "wo-WO-1234", "tr-12-x-3", "cy-flush", "insp-access". */
  key: string;
  label: string;
  skill: SimSkill;
  estHours: number;
  gate: "any" | "dry" | "warm";
  /** In-house winter limit applies (deck concrete or joint work). */
  winterWork: boolean;
  closure: "none" | "lane" | "full";
  cost: number | null;
  costBasis: string | null;
  stream: "safety" | "preservation" | "repair";
  source: "work-order" | "treatment" | "preservation" | "inspection";
  /** Risk reduction per unit of probability (Assumed effectiveness). */
  effect: number;
  /** Earliest month (1-12) in the quarter's year. */
  earliestMonth: number | null;
  due: string | null;
  preferredCrew: string | null;
  note: string | null;
  simulated: boolean;
  assumed: boolean;
}

export interface Step {
  id: string;
  stage: Stage;
  /** Imperative verb phrase. */
  title: string;
  owner: Owner;
  due: Due;
  status: StepStatus;
  /** One sentence. */
  why: string;
  sources: Source[];
  items?: StepItem[];
  tags?: StepTag[];
  /** Crew work this step needs; fed to the dispatch simulation. */
  work?: CrewWork[];
}

/** Handbook urgency codes (BIH §4.6.4): I = Immediate, A = As soon as possible, P = Prioritize. */
export type Urgency = "I" | "A" | "P";
export const URGENCY_LABEL: Record<Urgency, string> = {
  I: "Immediate",
  A: "As soon as possible",
  P: "Prioritize",
};

export interface WorkflowBridge {
  bdept: string;
  bin: string;
  town: string;
  cluster: Cluster;
  facilityCarried: string;
  featureCrossed: string;
  condition: Condition;
  lowestRating: number | null;
  probability: number | null;
  district: string | null;
}

export interface Workflow {
  bridgeId: string;
  bridge: WorkflowBridge;
  band: ActionBand;
  urgency: Urgency;
  flags: string[]; // urgentFlags() output
  asOf: string;
  steps: Step[];
  /** First Ready step, else first Blocked step. */
  nextStepId: string | null;
  blockerCount: number;
  roadUserCostPerDay: number | null;
}

// ------------------------------------------------------------------ context

export interface CrewRecord {
  crew: string;
  district: string; // "1", "6"
  districtLabel: string;
  size: number | null;
  hoursPerWeek: number | null;
  canDo: string;
  cannotDo: string;
  winterRestriction: string;
  bookedThrough: string | null; // ISO
  contractor: boolean;
  /** Not in simulated_crews_calendar; profile copied from another crew. */
  assumed?: string;
}

export interface BridgeNbi {
  district: string | null; // Item 2, "1" | "4" | "6"
  ownerCode: string | null; // Item 22, "01" state, "03"/"04" town or city
  detourKm: number | null; // Item 19
  nhs: boolean; // Item 104
  maxSpanM: number | null; // Item 48
  countyCode: number | null; // Item 3
}

export type CitationTopic =
  | "critical-finding"
  | "load-posting"
  | "closure"
  | "scour"
  | "inspection-frequency"
  | "report-review"
  | "element-condition"
  | "treatment"
  | "traffic"
  | "crew"
  | "unit-prices"
  | "schedule"
  | "close-out";

export interface Citation {
  label: string;
  href: string;
  /** The cited report is a SIMULATED_* file. */
  simulated?: boolean;
}

export type ClosureKind = "under" | "lane-offpeak" | "lane-staged" | "full";

export interface WorkflowContext {
  /** ISO date the workflow is computed for. */
  asOf: string;
  nbi: BridgeNbi;
  crews: CrewRecord[];
  /** Hook: OCR citations from the document index (wired later). */
  citations?: (topic: CitationTopic, bridgeId?: string) => Citation[];
  /** Hook: shared road-user cost model, so every page shows the same figure. Falls back to ADT × detour × rate. */
  roadUserCost?: (args: { adt: number; detourKm: number; closure: ClosureKind; truckPct?: number | null }) => number | null;
}
