// Road-user cost constants and formula (FHWA-HOP-12-005 structure). No imports: safe anywhere,
// including Web Workers. Shared by model.ts and cost.ts.

/** USD (2024). Every value is "Assumed" in the UI; sources in ROAD_USER_COST_SOURCES. */
export const RUC = {
  votPersonHour: 21.8, // USDOT BCA guidance, personal travel, per person-hour
  carOccupancy: 1.67, // FHWA-HOP-12-005, local personal travel
  votTruckHour: 37.2, // USDOT BCA guidance, truck, per vehicle-hour
  vocCarPerKm: 0.505 / 1.609, // USDOT BCA guidance, light-duty, $/mile -> $/km
  vocTruckPerKm: 1.23 / 1.609, // USDOT BCA guidance, commercial truck, $/mile -> $/km
  detourKmhUrban: 40,
  detourKmhRural: 60,
};

export const ROAD_USER_COST_SOURCES: { label: string; value: string; source: string; tag: "Assumed" }[] = [
  { label: "Value of time", value: "$21.80 per person-hour x 1.67 occupancy; trucks $37.20 per vehicle-hour (2024 $)", source: "USDOT BCA Guidance 2026 as tabulated by Caltrans Cal-B/C federal comparison 2026; occupancy FHWA-HOP-12-005", tag: "Assumed" },
  { label: "Vehicle operating cost", value: "$0.505/mile cars, $1.23/mile trucks (2024 $)", source: "USDOT BCA Guidance as tabulated by Caltrans Cal-B/C federal comparison 2026", tag: "Assumed" },
  { label: "Detour speed", value: "40 km/h urban, 60 km/h rural", source: "Engineering judgement; FHWA-HOP-12-005 Ex. 2.2 uses 40 mph", tag: "Assumed" },
  { label: "Method", value: "Queue veh-h x VOT + diverted veh x (detour km x VOC + detour time x VOT)", source: "FHWA-HOP-12-005 (Mallela & Sadasivam 2011)", tag: "Assumed" },
];

/** Mixed value of time per vehicle-hour and VOC per vehicle-km for a truck share 0-1. */
export function mixRates(truckShare: number): { votPerVehHour: number; vocPerVehKm: number } {
  const t = Math.min(1, Math.max(0, truckShare));
  return {
    votPerVehHour: (1 - t) * RUC.votPersonHour * RUC.carOccupancy + t * RUC.votTruckHour,
    vocPerVehKm: (1 - t) * RUC.vocCarPerKm + t * RUC.vocTruckPerKm,
  };
}

/** Daily road-user cost from modelled flows. */
export function rucFromFlows(f: { queueVehHours: number; divertedPerDay: number; detourKm: number; detourMin: number; truckShare: number }): number {
  const { votPerVehHour, vocPerVehKm } = mixRates(f.truckShare);
  return f.queueVehHours * votPerVehHour + f.divertedPerDay * (f.detourKm * vocPerVehKm + (f.detourMin / 60) * votPerVehHour);
}
