// Shared road-user cost per day for a closure. Pure (no server-only imports): safe in a Web Worker.
// Uses the same hourly work-zone model as the Live view, so every page gets the same number.
import { buildZone, scenario, type DayType } from "./model";
import type { BridgeGeometry, ClosureType } from "./types";

export { ROAD_USER_COST_SOURCES, RUC, mixRates, rucFromFlows } from "./cost-core";

export interface RoadUserCostInput {
  adt: number | null; // Item 29
  detourKm: number | null; // Item 19; null/0/199 = unknown
  closure: ClosureType;
  truckPct?: number | null; // Item 109
  /** Optional refinements; defaults are flagged in notes. */
  lanes?: number | null; // Item 28A
  functionalClass?: string | null; // Item 26, e.g. "14"
  trafficDirection?: number | null; // Item 102
  /** Used when detourKm is unknown (e.g. district median). Default 3 km. */
  detourKmFallback?: number;
  dayType?: DayType;
}

export function roadUserCostPerDay(input: RoadUserCostInput): { usd: number; notes: string[] } {
  const notes: string[] = [];
  if (input.adt == null || input.adt <= 0) return { usd: 0, notes: ["ADT 0 or unknown (Item 29): left out of road-user cost."] };
  if (input.closure === "none") return { usd: 0, notes };
  let fc = input.functionalClass?.padStart(2, "0") ?? null;
  if (!fc) {
    fc = "16";
    notes.push("Functional class not given; assumed urban minor arterial (Item 26 = 16).");
  }
  let lanes = input.lanes ?? 0;
  if (lanes <= 0) {
    lanes = 2;
    notes.push("Lanes not given; assumed 2.");
  }
  const det = input.detourKm != null && input.detourKm > 0 && input.detourKm !== 199 ? input.detourKm : null;
  const g: BridgeGeometry = {
    id: "cost",
    name: "",
    center: [0, 0],
    bearing: null,
    lengthM: null,
    maxSpanM: null,
    spans: 0,
    deckWidthM: null,
    roadwayWidthM: null,
    skewDeg: null,
    lanesOn: lanes,
    lanesUnder: 0,
    vertClearanceM: null,
    structureKind: "",
    structureType: "",
    overWater: false,
    lowestRating: null,
    condition: null,
    traffic: {
      adt: input.adt,
      adtYear: null,
      truckPct: input.truckPct ?? null,
      detourKm: det,
      detourKmFallback: input.detourKmFallback ?? 3,
      adtFallback: input.adt,
      functionalClass: fc,
      functionalClassLabel: `Class ${fc}`,
      trafficDirection: input.trafficDirection ?? 2,
      district: "?",
      cluster: "",
    },
  };
  const r = scenario(g, buildZone(g, input.closure), input.dayType ?? "weekday");
  // Keep only the notes that matter for a cost figure.
  notes.push(...r.threshold.notes.filter((n) => /Detour length unknown|Truck share blank|full closure|both directions/.test(n)));
  return { usd: r.threshold.roadUserCostPerDay, notes };
}
