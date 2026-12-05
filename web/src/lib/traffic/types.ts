// Shared contract between the work-zone traffic engine (src/lib/traffic/*, src/app/api/traffic/*)
// and the 3D view (src/app/live/*, src/components/live/*). Change only by agreement.

/** [lon, lat] */
export type LngLat = [number, number];

export type DataTag = "NBI" | "Modelled" | "Simulated" | "Assumed" | "Live · TomTom";

/** Bridge geometry for the 3D model, straight from NBI items (metres). */
export interface BridgeGeometry {
  id: string;
  name: string; // facility over feature
  center: LngLat; // Items 16/17
  /** Bearing of the roadway in degrees from north, from the TomTom road snap or the route; null if unknown. */
  bearing: number | null;
  lengthM: number | null; // Item 49
  maxSpanM: number | null; // Item 48
  spans: number; // Items 45 + 46
  deckWidthM: number | null; // Item 52
  roadwayWidthM: number | null; // Item 51
  skewDeg: number | null; // Item 34
  lanesOn: number; // Item 28A
  lanesUnder: number; // Item 28B
  vertClearanceM: number | null; // Item 10 / 54B
  structureKind: string; // Item 43A label (Concrete, Steel, ...)
  structureType: string; // Item 43B label (Stringer/Multi-beam, Slab, Arch, Truss, ...)
  overWater: boolean;
  lowestRating: number | null;
  condition: "G" | "F" | "P" | null;
  /** Added by the traffic engine (optional): NBI traffic inputs the model reads. */
  traffic?: BridgeTrafficInputs;
}

/** NBI traffic fields behind the model. Added field; all values straight from NBI unless flagged. */
export interface BridgeTrafficInputs {
  adt: number | null; // Item 29; null when 0 or blank
  adtYear: number | null; // Item 30
  truckPct: number | null; // Item 109
  /** Item 19 additional travel if the bridge closes (km); null when 0, 199 or blank. */
  detourKm: number | null;
  /** District median of valid Item 19 values, used when detourKm is null. */
  detourKmFallback: number;
  /** Median ADT of bridges with the same Item 26 class, used when adt is null. */
  adtFallback: number;
  functionalClass: string; // Item 26 code, e.g. "11"
  functionalClassLabel: string;
  trafficDirection: number | null; // Item 102: 1 one-way, 2 two-way, 3 one-lane two-way
  district: string; // Item 2
  cluster: string;
}

export type ClosureType = "none" | "shoulder" | "one-lane" | "half-width" | "full";

export interface WorkZone {
  closure: ClosureType;
  lanesOpen: number;
  /** Optional window, e.g. from the crew simulation. ISO dates. */
  start?: string;
  end?: string;
  nightOnly?: boolean;
  source: DataTag; // "Simulated" when it comes from the crew plan, "Assumed" when the user picks it
}

/** One hour of the modelled day at the bridge. */
export interface HourFlow {
  hour: number; // 0–23
  demandVph: number; // vehicles per hour wanting to cross (both directions)
  capacityVph: number; // capacity with the work zone applied
  servedVph: number; // min(demand, capacity) after diversion
  divertedVph: number; // sent to the detour
  vc: number; // demand / capacity, before diversion
  queueVeh: number; // deterministic queue at end of hour
  delayMinPerVeh: number;
  /** Added (optional): diverted / spare detour capacity, worst direction. */
  detourVc?: number;
  /** Added (optional): max(bridge v/c after diversion incl. queue, detourVc). Drives the verdict. */
  systemVc?: number;
  /** Added (optional): demand and capacity of the busier direction, the one `vc` is measured on. */
  critDemandVph?: number;
  critCapacityVph?: number;
}

export interface Route {
  id: "main" | "detour" | string;
  coords: LngLat[];
  lengthKm: number;
  travelMin: number;
  /** Speed / free-flow speed (0–1) per segment when live data is on. */
  congestion?: number[];
  source: DataTag;
  /** Added (optional): false when coords are a stub (no TomTom key); do not draw it as a road. */
  geometryKnown?: boolean;
}

export interface LiveFlow {
  currentSpeedKph: number;
  freeFlowSpeedKph: number;
  currentTravelSec: number;
  freeFlowTravelSec: number;
  confidence: number;
  roadClosure: boolean;
  coords: LngLat[]; // the segment TomTom matched
  fetchedAt: string; // ISO
}

/** Threshold check the desk cares about: does the bridge + detour hold the traffic? */
export interface ThresholdResult {
  peakHour: number;
  peakVc: number;
  hoursOverCapacity: number; // vc > 1
  maxQueueVeh: number;
  maxQueueKm: number;
  detourAddedMin: number;
  roadUserCostPerDay: number; // USD, FHWA method
  verdict: "holds" | "strained" | "fails"; // vc ≤ 0.85 / ≤ 1.0 / > 1.0
  notes: string[]; // e.g. "Detour length unknown in NBI (Item 19 = 0); used district median"
  /** Added (optional): hours with systemVc > 1 (bridge + detour cannot carry the traffic). */
  hoursOverThreshold?: number;
  /** Added (optional): vehicles per day sent to the detour. */
  divertedPerDay?: number;
  /** Added (optional): total queue delay at the bridge, vehicle-hours per day. */
  queueDelayVehHours?: number;
}

export interface WorkZoneScenario {
  bridge: BridgeGeometry;
  zone: WorkZone;
  dayType: "weekday" | "saturday" | "sunday";
  hours: HourFlow[];
  routes: Route[]; // main crossing + detour
  threshold: ThresholdResult;
  live: LiveFlow | null; // null when no TOMTOM_API_KEY or the call failed
  liveStatus: "on" | "no-key" | "error";
  assumptions: { label: string; value: string; source: string; tag?: DataTag }[]; // tag added (optional)
  /** Added (optional): ISO time the scenario was computed. */
  computedAt?: string;
}
