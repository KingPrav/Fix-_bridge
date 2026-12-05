import type { BridgeGeometry, BridgeTrafficInputs } from "../src/lib/traffic/types.ts";

export function bridge(lanesOn: number, traffic: Partial<BridgeTrafficInputs>): BridgeGeometry {
  return {
    id: "test",
    name: "Test bridge",
    center: [-71.06, 42.36],
    bearing: null,
    lengthM: 100,
    maxSpanM: 30,
    spans: 3,
    deckWidthM: 20,
    roadwayWidthM: 18,
    skewDeg: 0,
    lanesOn,
    lanesUnder: 0,
    vertClearanceM: null,
    structureKind: "Concrete",
    structureType: "Slab",
    overWater: false,
    lowestRating: 6,
    condition: "F",
    traffic: {
      adt: 10000,
      adtYear: 2022,
      truckPct: 5,
      detourKm: 5,
      detourKmFallback: 4,
      adtFallback: 2500,
      functionalClass: "16",
      functionalClassLabel: "Urban minor arterial",
      trafficDirection: 2,
      district: "4",
      cluster: "",
      ...traffic,
    },
  };
}

/** Urban interstate, 6 lanes, 120k ADT. */
export const highAdt = () => bridge(6, { adt: 120000, functionalClass: "11", functionalClassLabel: "Urban interstate", truckPct: 8 });
/** Rural local road, 2 lanes, 300 ADT. */
export const lowAdt = () => bridge(2, { adt: 300, functionalClass: "09", functionalClassLabel: "Rural local", truckPct: 2, detourKm: 6 });
