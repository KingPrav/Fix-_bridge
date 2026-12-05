import { actionBand, type ActionBand } from "@/lib/actions";
import type { BridgeSummary, Cluster, Condition } from "@/lib/types";

/** The slice of BridgeSummary the list table needs. Keeps the client payload small. */
export interface BridgeRow {
  id: string;
  bdept: string;
  bin: string;
  town: string;
  cluster: Cluster;
  /** Facility carried (Item 7). */
  road: string;
  /** Feature intersected (Item 6A). */
  feature: string;
  condition: Condition;
  deck?: number;
  superstructure?: number;
  substructure?: number;
  /** FHWA action band from the lowest rating (lib/actions.ts). */
  band: ActionBand;
  yearBuilt?: number;
  adt?: number;
  /** Decoded Item 41 label, only set when the bridge is posted, closed or otherwise restricted. */
  posting?: string;
  scourCritical: boolean;
  /** Feature intersected is coded as water (Item 6A starts with WATER). */
  overWater: boolean;
  /** Decision tree probability of Priority Review, 0..1. */
  probability?: number;
  /** The Priority Review rule applied to the real ratings. */
  actual?: 0 | 1;
  /** Evidence points (secondary checklist score). */
  score: number;
  /** 1-based rank in the model ordering from lib/data.ts (probability, then evidence points). */
  rank: number;
  /** From a SIMULATED source. */
  openWorkOrders: number;
}

// Same codes the KPI "posted or closed" count uses in lib/bridges.ts (A = open).
const POSTED_OR_CLOSED = new Set(["B", "D", "E", "K", "P", "R"]);

// null -> undefined so TanStack's sortUndefined: "last" keeps blanks at the bottom.
const num = (v: number | null) => (v == null ? undefined : v);

export function toBridgeRows(bridges: BridgeSummary[]): BridgeRow[] {
  // getBridges() already returns bridges in model order.
  return bridges.map((b, i) => ({
    id: b.id,
    bdept: b.bdept,
    bin: b.bin,
    town: b.town,
    cluster: b.cluster,
    road: b.facilityCarried,
    feature: b.featureCrossed,
    condition: b.condition,
    deck: num(b.deck),
    superstructure: num(b.superstructure),
    substructure: num(b.substructure),
    band: actionBand(b),
    yearBuilt: num(b.yearBuilt),
    adt: num(b.adt),
    posting: POSTED_OR_CLOSED.has(b.postingStatus) ? b.postingLabel : undefined,
    scourCritical: b.scourCritical,
    overWater: /\bWATER\b/i.test(b.featureCrossed),
    probability: b.model?.probability,
    actual: b.model?.actual,
    score: b.score,
    rank: i + 1,
    openWorkOrders: b.openWorkOrders,
  }));
}
