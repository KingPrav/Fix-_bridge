// Shared contract between the data layer and the UI. Change only by agreement.

export type Condition = "G" | "F" | "P";
export type Cluster = "Greater Boston" | "Western MA";

export interface ScoreReason {
  points: number;
  label: string; // plain sentence, e.g. "Rated Poor overall (lowest rating 4)"
}

export interface BridgeSummary {
  id: string; // STRUCTURE_NUMBER_008
  bdept: string; // e.g. "A-13-025" (chars 1-6 of id, formatted X-NN-NNN)
  bin: string; // chars 7-9 of id
  town: string;
  cluster: Cluster;
  facilityCarried: string; // FACILITY_CARRIED_007, trimmed
  featureCrossed: string; // FEATURES_DESC_006A, trimmed
  yearBuilt: number | null;
  yearReconstructed: number | null; // null when 0
  adt: number | null;
  truckPct: number | null;
  condition: Condition;
  deck: number | null; // null when "N"
  superstructure: number | null;
  substructure: number | null;
  channel: number | null;
  culvert: number | null;
  lowestRating: number | null;
  structuralEval: number | null;
  scourCode: string | null; // raw SCOUR_CRITICAL_113
  scourCritical: boolean; // numeric code <= 3
  postingStatus: string; // OPEN_CLOSED_POSTED_041 raw code
  postingLabel: string; // decoded, e.g. "Posted for load"
  lastInspection: string | null; // ISO yyyy-mm-01 from DATE_OF_INSPECT_090 (MMYY)
  inspectFreqMonths: number | null;
  nextInspectionDue: string | null; // ISO
  inspectionOverdue: boolean; // due < today
  lat: number;
  lon: number; // negative (west)
  deckArea: number | null;
  score: number;
  reasons: ScoreReason[];
  openWorkOrders: number; // SIMULATED source
  // Decision tree (main ranking). Filled by lib/data.ts from the model artifact.
  model?: {
    probability: number; // 0..1, Priority Review
    predicted: 0 | 1;
    actual: 0 | 1; // priority rule applied to the real ratings
  };
}

export interface RatingPoint {
  year: number;
  deck: number | null;
  superstructure: number | null;
  substructure: number | null;
}

export interface ElementRow {
  elementNo: number;
  name: string;
  parentElementNo: number | null;
  totalQty: number;
  cs1: number;
  cs2: number;
  cs3: number;
  cs4: number;
}

export interface WorkOrder {
  // SIMULATED source: label it in the UI
  id: string;
  opened: string;
  closed: string | null;
  workType: string;
  category: string;
  crew: string;
  estHours: number | null;
  actualHours: number | null;
  status: string;
}

export interface StormEvent {
  id: string;
  date: string; // ISO
  type: string;
  zone: string;
  narrative: string;
}

export interface InspectionReport {
  file: string; // path relative to data/bridges/docs, e.g. "SIMULATED_inspection_reports/B-16-117_3HF_Boston_routine_2023-10-15.pdf"
  source: "Public" | "Simulated";
  kind: string; // routine | special | post-flood | prior | scanned | other
  date: string | null; // ISO from file name when present
  url: string; // /api/reports/<file>
}

export interface Kpis {
  total: number;
  poor: number;
  postedOrClosed: number;
  inspectionOverdue: number;
  scourCriticalWithFlood: number;
  openWorkOrders: number; // SIMULATED
}
