// Shared industry vocabulary: FHWA action bands and a glossary of NBI terms.
// Sources: FHWA Bridge Preservation Guide (2018, FHWA-HIF-18-022) Appendix B;
// FHWA Recording and Coding Guide (NBI items); AASHTO Manual for Bridge Element Inspection.
// See docs/research/06-preservation.md and 07-rehab-replace.md.
import type { BridgeSummary } from "./types";

export type ActionBand = "cyclical" | "condition" | "rehab";

export const ACTION_BANDS: Record<
  ActionBand,
  { label: string; short: string; nbi: string; cs: string; examples: string; source: string }
> = {
  cyclical: {
    label: "Cyclical preservation",
    short: "Preserve",
    nbi: "Lowest NBI rating 7–9",
    cs: "Elements mostly CS1",
    examples: "Deck washing and drain flushing each spring, deck sealing every 4–5 years, bearing cleaning every 4 years",
    source: "FHWA Bridge Preservation Guide (2018), Appendix B",
  },
  condition: {
    label: "Condition-based maintenance",
    short: "Maintain",
    nbi: "Lowest NBI rating 5–6",
    cs: "Elements in CS2–CS3",
    examples: "Joint repair or reseal, deck patching, spot painting, crack sealing; overlay once 15–20% of the deck is deteriorated",
    source: "FHWA Bridge Preservation Guide (2018), Appendix B",
  },
  rehab: {
    label: "Rehabilitate or replace",
    short: "Rehab / replace",
    nbi: "Lowest NBI rating 4 or below",
    cs: "Elements in CS4",
    examples: "Deck or superstructure replacement, substructure repair, strengthening; choose by life-cycle cost",
    source: "FHWA Bridge Preservation Guide (2018), Appendix B; FHWA LCCA guidance",
  },
};

/** FHWA band from the lowest of deck / superstructure / substructure (culvert if present). */
export function actionBand(b: Pick<BridgeSummary, "lowestRating" | "condition">): ActionBand {
  const r = b.lowestRating;
  if (r == null) return b.condition === "P" ? "rehab" : b.condition === "F" ? "condition" : "cyclical";
  if (r <= 4) return "rehab";
  if (r <= 6) return "condition";
  return "cyclical";
}

/** Items that override the band: act now regardless of the plan. */
export function urgentFlags(
  b: Pick<BridgeSummary, "postingStatus" | "postingLabel" | "scourCritical" | "structuralEval">,
): string[] {
  const flags: string[] = [];
  if (b.postingStatus === "K") flags.push("Closed to traffic");
  else if (["B", "D", "E", "P", "R"].includes(b.postingStatus)) flags.push(b.postingLabel);
  if (b.scourCritical) flags.push("Scour critical (Item 113 ≤ 3)");
  if (b.structuralEval != null && b.structuralEval <= 2) flags.push("Structural evaluation ≤ 2 (Item 67)");
  return flags;
}

/** Short definitions for terms practitioners know but visitors may not. */
export const GLOSSARY: Record<string, string> = {
  NBI: "National Bridge Inventory: the FHWA database every state reports to each year.",
  "BR. DEPT. NO.": "MassDOT bridge department number, e.g. B-16-281 (town code + number).",
  BIN: "MassDOT Bridge Identification Number, three characters, unique statewide.",
  "Item 58": "Deck condition rating, 0–9.",
  "Item 59": "Superstructure condition rating, 0–9.",
  "Item 60": "Substructure condition rating, 0–9.",
  "Item 61": "Channel and channel protection rating, 0–9 (bridges over water).",
  "Item 62": "Culvert condition rating, 0–9 (culverts only).",
  "Item 67":"Structural evaluation: an appraisal of load capacity and condition, 0–9.",
  "Item 41": "Open, posted or closed status.",
  "Item 113": "Scour critical code. 3 or lower means the foundation is judged unstable for scour.",
  "Item 91": "Designated inspection frequency, in months.",
  ADT: "Average daily traffic (Item 29).",
  "Good / Fair / Poor": "FHWA class from the lowest of Items 58–62: 7–9 Good, 5–6 Fair, 4 or less Poor.",
  CS1: "Element condition state 1: good.",
  CS2: "Element condition state 2: fair.",
  CS3: "Element condition state 3: poor.",
  CS4: "Element condition state 4: severe; may affect strength or serviceability.",
  Posted: "A load limit is signed on the bridge (Item 41 code P or R).",
  "Priority Review": "BridgeWatch label: Poor overall, or lowest rating ≤ 5 on a busy bridge, or structural evaluation ≤ 4.",
};
