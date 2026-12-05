// The rule book behind every workflow step: where each rule comes from, and the
// few constants the engine assumes. Page numbers are the handbook's printed
// page numbers (4-17 = chapter 4, page 17); for the FHWA Coding Guide they are
// PDF page numbers.
import type { BridgeNbi, CrewRecord, Source } from "./types";

const HB4 = "data/bridges/rules/PUBLIC_massdot_inspection_handbook/bih_chapter4.pdf";
const HB9 = "data/bridges/rules/PUBLIC_massdot_inspection_handbook/bih_chapter9.pdf";
const CG = "data/bridges/rules/PUBLIC_massdot_inspection_handbook/fhwa_nbi_coding_guide_1995.pdf";
const TPL = "data/bridges/templates/PUBLIC_massdot_schedule_templates";
const RES = "docs/research";

const rule = (label: string, ref: string, assumed?: boolean): Source => ({
  label,
  kind: "rule",
  ref,
  ...(assumed ? { assumed } : {}),
});

export const SRC = {
  // MassDOT Bridge Inspection Handbook, chapter 4
  criticalNotify: rule(
    "Bridge Inspection Handbook §4.7: critical deficiency, notify DBIE then District Bridge Engineer at once",
    `${HB4}, §4.7, p. 4-17`,
  ),
  criticalMunicipal: rule(
    "Bridge Inspection Handbook §4.7.2: DBIE notifies the town's officials at once",
    `${HB4}, §4.7.2, p. 4-17`,
  ),
  criticalFollowUp: rule(
    "Bridge Inspection Handbook §4.7.3: follow-up no later than one month after the critical finding",
    `${HB4}, §4.7.3, p. 4-18`,
  ),
  specialMember: rule(
    "Bridge Inspection Handbook §4.5.2: special member inspections get top priority, early in the month",
    `${HB4}, §4.5.2, p. 4-4`,
  ),
  barricades: rule(
    "Bridge Inspection Handbook §4.5.3: set a schedule to check barricades and hazard devices until fixed",
    `${HB4}, §4.5.3, p. 4-5`,
  ),
  scourPoa: rule(
    "Bridge Inspection Handbook §4.5.4: scour critical (Item 113 ≤ 3) needs stream-bed profiles for the Plan of Action",
    `${HB4}, §4.5.4, p. 4-5`,
  ),
  planOfInspection: rule(
    "Bridge Inspection Handbook §4.5.5: review previous reports and load rating; arrange traffic set-up and details",
    `${HB4}, §4.5.5, p. 4-5`,
  ),
  scourReeval: rule(
    "Bridge Inspection Handbook §4.5.9.2: after scour repairs, send the inspection for Item 113 re-evaluation",
    `${HB4}, §4.5.9.2, p. 4-8`,
  ),
  sdReporting: rule(
    "Bridge Inspection Handbook §4.5.10: a rating of 4 or lower goes to the DBIE so Items 90 to 92 are recoded",
    `${HB4}, §4.5.10, pp. 4-8 to 4-9`,
  ),
  weightPosting: rule(
    "Bridge Inspection Handbook §4.5.11.4: check at-bridge and advance weight posting signs",
    `${HB4}, §4.5.11.4, p. 4-10`,
  ),
  adtCount: rule(
    "Bridge Inspection Handbook §4.5.11.5: no current count means a manual traffic count",
    `${HB4}, §4.5.11.5, pp. 4-10 to 4-11`,
  ),
  urgencyCodes: rule(
    "Bridge Inspection Handbook §4.6.4: urgency codes P (prioritize), A (as soon as possible), I (immediate)",
    `${HB4}, §4.6.4, p. 4-13`,
  ),
  reportRouting: rule(
    "Bridge Inspection Handbook §4.7: reports go to the DBIE, then to the District Bridge Engineer for corrective action",
    `${HB4}, §4.7, p. 4-17`,
  ),
  elementUpdate: rule(
    "Bridge Inspection Handbook §4.4: revise element-level data to document repairs",
    `${HB4}, §4.4, p. 4-2`,
  ),
  initialInspection: rule(
    "Bridge Inspection Handbook §4.5.1: initial inspection after rehabilitation or replacement",
    `${HB4}, §4.5.1, p. 4-3`,
  ),
  // Chapter 9, MassDOT Supplemental Coding Guide
  item41: rule(
    "MassDOT Supplemental Coding Guide, Item 41: load posting signs at least 100 ft from the bridge (MGL c.85 §34)",
    `${HB9}, Item 41, p. 9-17`,
  ),
  item91: rule(
    "MassDOT Supplemental Coding Guide, Item 91: the most frequent regular inspection interval",
    `${HB9}, Item 91, p. 9-21`,
  ),
  // FHWA Recording and Coding Guide (1995)
  cgItem19: rule(
    "FHWA Coding Guide, Item 19: detour 000 = bypass at the site, 199 = 199 km or more",
    `${CG}, Item 19, PDF p. 21`,
  ),
  cgItem41: rule("FHWA Coding Guide, Item 41: open, posted or closed codes", `${CG}, Item 41, PDF p. 34`),
  cgItem67: rule(
    "FHWA Coding Guide, Item 67: 2 = basically intolerable, high priority of replacement",
    `${CG}, Item 67, PDF p. 56`,
  ),
  cgItem91: rule(
    "FHWA Coding Guide, Item 91: 24-month standard, shorter for posted bridges; special inspections after floods",
    `${CG}, Item 91, PDF p. 73`,
  ),
  cgItem113: rule(
    "FHWA Coding Guide, Item 113: code 2 means immediate scour countermeasures",
    `${CG}, Item 113, PDF pp. 86 to 87`,
  ),
  // Schedule templates
  templateState: rule(
    "MassDOT typical bridge schedule, state right-of-way: PRC approval to construction NTP",
    `${TPL}/typical_bridge_state_ROW.pdf, p. 1, rows CNT.MS.005 to CNT.MS.100`,
  ),
  templateMunicipal: rule(
    "MassDOT typical bridge schedule, municipal right-of-way: PRC approval to construction NTP",
    `${TPL}/typical_bridge_municipal_ROW.pdf, p. 1, rows CNT.MS.005 to CNT.MS.100`,
  ),
  smallBridge: rule(
    "MassDOT Municipal Small Bridge Program: town bridges with 10 to 20 ft spans",
    "data/bridges/rules/DERIVED_small_bridge_program.md",
  ),
  // Research notes
  bands: rule("FHWA Bridge Preservation Guide (2018) Appendix B action bands", `${RES}/06-preservation.md`),
  treatmentMatrix: rule("Treatment matrix: element condition state to work, unit and pay item", `${RES}/09-treatment-matrix.md`),
  rehabReplace: rule("Rehab vs replace rules and FHWA 2025 Massachusetts unit costs", `${RES}/07-rehab-replace.md, §1 and §2`),
  seasons: rule(
    "MassDOT standard calendars: winter weather restriction, no HMA paving 15 Nov to 1 Apr",
    `${RES}/08-practitioners-orgs.md (R26)`,
  ),
  holidays: rule(
    "MassDOT holiday moratorium (E-04-002 and holiday advisories): no work the day before, of and after a holiday",
    `${RES}/01-traffic-events.md, Event and holiday calendar approach`,
    true,
  ),
  closureHours: rule(
    "MassDOT E-04-002: no weekend work without approval; weekday lane closures 9:00 to 3:30",
    `${RES}/01-traffic-events.md, sources table`,
    true,
  ),
  roadUserCost: rule(
    "Road-user cost = ADT × detour length × cost per km (FHWA-HOP-12-005 structure)",
    `${RES}/07-rehab-replace.md, §4`,
  ),
  posting30: rule("23 CFR 650.313: post within 30 days of the rating", `${RES}/07-rehab-replace.md, §2 (Interim: load posting)`),
} as const;

export const DATA = {
  bridges: (cols: string): Source => ({ label: `NBI 2025 record (${cols})`, kind: "data", ref: `derived_bridges: ${cols}` }),
  elements: (): Source => ({ label: "Element condition states (2025)", kind: "data", ref: "derived_elements" }),
  unitCosts: (items: string): Source => ({
    label: `MassDOT 2026 bid prices, item ${items}`,
    kind: "data",
    ref: `derived_unit_costs: item_no ${items}`,
  }),
  crews: (crew: string): Source => ({
    label: `Crew calendar: ${crew}`,
    kind: "simulated",
    ref: `simulated_crews_calendar: CREW = ${crew}`,
  }),
  workOrders: (what: string): Source => ({ label: `Work orders: ${what}`, kind: "simulated", ref: "simulated_work_orders" }),
  storms: (): Source => ({ label: "NOAA storm events since the last inspection", kind: "data", ref: "public_storm_events" }),
};

/** Bid tabulations the unit prices come from (served through /api/reports). */
export const BID_TABS: { contract: string; file: string; label: string }[] = [
  { contract: "612159", file: "PUBLIC_bid_tabulations/bernardston_B-10-001_2026-10-21.pdf", label: "Bernardston B-10-001 bid tab" },
  { contract: "608634", file: "PUBLIC_bid_tabulations/deerfield_D-06-001_2026-07-15.pdf", label: "Deerfield D-06-001 bid tab" },
  { contract: "612184", file: "PUBLIC_bid_tabulations/revere_R-05-015_2026-10-21.pdf", label: "Revere R-05-015 bid tab" },
];

// ------------------------------------------------------------------ assumed constants

/**
 * Vehicle operating cost per vehicle-km for road-user cost. Assumed: the IRS 2025
 * standard mileage rate ($0.70 per mile). 07-rehab-replace.md says to load VOC as
 * config, not as a verified constant; travel time is left out, so this is a floor.
 */
export const COST_PER_VEH_KM = 0.435;

/** Work days in one crew booking window. Assumed. */
export const WINDOW_WORKDAYS = 5;

/** Spring items (washing, bearing cleaning) wait for the end of the salting season. Assumed: from Apr 1. */
export const SPRING_START: [number, number] = [4, 1];

/** Painting needs above 45 °F: assumed Apr 15 to Oct 15 in Massachusetts. */
export const PAINT_SEASON = { from: [10, 16] as [number, number], to: [4, 14] as [number, number] };

/** No HMA paving 15 Nov to 1 Apr (08-practitioners-orgs.md, R26). */
export const HMA_BLACKOUT = { from: [11, 15] as [number, number], to: [3, 31] as [number, number] };

/** Look-back for "recently done" cyclical work. */
export const DONE_LOOKBACK_DAYS = { flush: 365, bearings: 4 * 365, seal: 4 * 365 } as const;

/** Schedule templates (p. 1, CNT.MS rows), in days. */
export const TEMPLATE = {
  state: { prcToAdvertise: 1265, advertiseToBid: 38, bidToNtp: 63 }, // 4/3/2023 -> 9/19/2026 -> 10/27/2026 -> 12/29/2026
  municipal: { prcToAdvertise: 1244, advertiseToBid: 38, bidToNtp: 63 }, // 4/3/2023 -> 8/29/2026 -> 10/6/2026 -> 12/8/2026
} as const;

/** Small Bridge Program span limits, 10 to 20 ft in metres (Item 48 is in metres). */
export const SMALL_BRIDGE_SPAN_M = { min: 3.048, max: 6.096 } as const;

// ------------------------------------------------------------------ crews

/** In-house crew skills as written in CAN_DO (simulated_crews_calendar). */
export type Skill = "joints" | "deck patching" | "drains" | "railing" | "bearings cleaning" | "signs";

export function hasSkill(crew: CrewRecord, skill: string): boolean {
  return crew.canDo.toLowerCase().includes(skill.toLowerCase());
}

/**
 * Crews for a bridge's district. District 4 has no crew in the calendar, so its
 * work goes to D6-CONTRACTOR (Assumed). D1-BRG3 appears in work orders but not
 * in the calendar; the data layer adds it with D1-BRG2's profile (Assumed).
 */
export function crewsForDistrict(
  crews: CrewRecord[],
  district: string | null,
): { inHouse: CrewRecord[]; contractor: CrewRecord | null; note: string | null } {
  const d = district ?? "";
  const local = crews.filter((c) => c.district === d);
  if (local.length) {
    return {
      inHouse: local.filter((c) => !c.contractor),
      contractor: local.find((c) => c.contractor) ?? null,
      note: null,
    };
  }
  const fallback = crews.find((c) => c.crew === "D6-CONTRACTOR") ?? null;
  return {
    inHouse: [],
    contractor: fallback,
    note: `District ${d || "unknown"} has no crew in the calendar, so work goes to D6-CONTRACTOR (Assumed).`,
  };
}

export function isMunicipal(nbi: BridgeNbi): boolean {
  return nbi.ownerCode === "03" || nbi.ownerCode === "04";
}

export function isSuffolk(nbi: BridgeNbi): boolean {
  return nbi.countyCode === 25;
}
