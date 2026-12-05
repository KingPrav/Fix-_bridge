// Bands for the map ramp (--priority-1..4), cut on the decision tree's
// probability that a bridge meets the Priority Review rule.
export type Band = 1 | 2 | 3 | 4;

export const BANDS: { band: Band; label: string; range: string }[] = [
  { band: 4, label: "Highest", range: "75% or more" },
  { band: 3, label: "High", range: "50 to 74%" },
  { band: 2, label: "Moderate", range: "25 to 49%" },
  { band: 1, label: "Low", range: "under 25%" },
];

export function priorityBand(probability: number | null | undefined): Band {
  const p = probability ?? 0;
  if (p >= 0.75) return 4;
  if (p >= 0.5) return 3;
  if (p >= 0.25) return 2;
  return 1;
}

/** "87%" for display; "—" when the model has no prediction. */
export function formatProbability(probability: number | null | undefined): string {
  return probability == null ? "—" : `${Math.round(probability * 100)}%`;
}

/** The real rule outcome, worded so a prediction is never mistaken for a rating. */
export function ruleLabel(actual: 0 | 1 | null | undefined): string {
  if (actual == null) return "—";
  return actual === 1 ? "Meets priority rule" : "Does not";
}
