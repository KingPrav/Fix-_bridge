// Element condition state -> recommended work, cost and crew.
//
// Encodes the treatment matrix in docs/research/09-treatment-matrix.md. Do not read
// docs/research/09-treatment-applied.csv at runtime; this file is the rule set.
// - Treatment per family and CS: FHWA Bridge Preservation Guide (2018, FHWA-HIF-18-022)
//   Appendix B, with element wording from the NJDOT Pontis Coding Guide (2003).
// - Units: FHWA SNBIBE (2014) Table 1.
// - Prices: median low-bid unit price from MassDOT 2026 bid tabulations in derived_unit_costs
//   (contracts 612159 Bernardston, 608634 Deerfield, 612184 Revere). Priced only when units
//   convert exactly (SF->SY /9, LF->FT, EA->EA); no depth, weight or thickness is assumed.
// - Crew fit and in-house winter limits: simulated_crews_calendar (Simulated).
// - Other season limits: docs/research/06-preservation.md (KTC-16-22) and
//   08-practitioners-orgs.md (MassDOT Controls Guidelines, Att. A, Rev 3 2024).
// - Cyclical items and the 15% patch-to-overlay switch: 06-preservation.md, 08-practitioners-orgs.md
//   (FHWA-HIF-23-064 peer exchange, NYSDOT 2008, WisDOT/Tabatabai 2016).
// - Rehab vs replace: 07-rehab-replace.md (FHWA Bridge Replacement Unit Costs 2025).
import type { ElementRow } from "@/lib/types";

export type WorkGroup = "safety" | "joints" | "deck" | "superstructure" | "substructure";
export const GROUP_ORDER: WorkGroup[] = ["safety", "joints", "deck", "superstructure", "substructure"];
export const GROUP_LABEL: Record<WorkGroup, string> = {
  safety: "Safety",
  joints: "Joints",
  deck: "Deck, wearing surface and railings",
  superstructure: "Superstructure and bearings",
  substructure: "Substructure",
};

export type Crew = "In-house" | "Contractor" | "None listed";
type ElementUnit = "SF" | "LF" | "EA";
type PayUnit = "SY" | "CY" | "FT" | "EA" | "LB" | "TON" | "LS";

export interface PayItem {
  item: string;
  desc: string;
  unit: PayUnit;
  price: number; // median low bid, USD per unit
  contracts: string;
}

/** MassDOT 2026 bid items used by the matrix (09-treatment-matrix.md, "Pay items used"). */
export const PAY_ITEMS: Record<string, PayItem> = {
  "127.4": { item: "127.4", desc: "RC deck excavation, full depth", unit: "SY", price: 700, contracts: "612159, 608634" },
  "127.41": { item: "127.41", desc: "RC deck excavation, partial depth", unit: "CY", price: 2800, contracts: "612159, 608634" },
  "909.5": { item: "909.5", desc: "Rapid setting concrete", unit: "CY", price: 3485, contracts: "612159, 608634" },
  "415.2": { item: "415.2", desc: "Pavement fine milling", unit: "SY", price: 15, contracts: "612184, 612159, 608634" },
  "450.601": { item: "450.601", desc: "Superpave bridge surface course 9.5 polymer", unit: "TON", price: 250, contracts: "612184, 612159, 608634" },
  "482.31": { item: "482.31", desc: "Sawing and sealing joints in asphalt at bridges", unit: "FT", price: 45, contracts: "612184" },
  "913.21": { item: "913.21", desc: "Anchor bolt corrective action at bearings", unit: "EA", price: 2500, contracts: "612159" },
  "106.88": { item: "106.88", desc: "Jacking and shoring", unit: "EA", price: 10000, contracts: "612159" },
  "107.97": { item: "107.97", desc: "Structural steel repairs", unit: "LB", price: 50, contracts: "612159" },
  "960.904": { item: "960.904", desc: "Miscellaneous steel repairs", unit: "LB", price: 69, contracts: "608634" },
  "961.201": { item: "961.201", desc: "Clean (full removal) and paint steel", unit: "LS", price: 1624000, contracts: "612159" },
  "629.4": { item: "629.4", desc: "CIP concrete median barrier, double faced", unit: "FT", price: 957, contracts: "612184" },
  "953.12": { item: "953.12", desc: "Temporary stabilization of masonry abutments", unit: "LS", price: 250000, contracts: "608634" },
};

// Season limits. In-house limits come from the Simulated crew calendar.
const SEASON = {
  inHouseWinter: { text: "Not Dec 1 – Mar 31 for in-house deck and joint work", simulated: true },
  contractConcrete: { text: "Dec 1 – Mar 15 only with cold-weather protection", simulated: true },
  joints: { text: "Not Dec 1 – Mar 31 in-house; hot-poured sealant needs 45–80 °F", simulated: true },
  paint: { text: "Only above 45 °F, humidity 85% or less", simulated: false },
  hma: { text: "No HMA paving Nov 15 – Apr 1", simulated: false },
  spring: { text: "Spring, after the salting season", simulated: false },
  dry: { text: "Dry, warm surface (late spring or summer)", simulated: false },
  none: { text: "No limit listed", simulated: false },
} as const;
export type Season = (typeof SEASON)[keyof typeof SEASON];

interface Rule {
  treatment: string;
  crew: Crew;
  season: Season;
  pay?: string; // pay item priced when units convert
  basis?: string; // what the price covers when it is not the whole job
  only?: number[]; // pay item applies only to these element numbers
  other?: string[]; // pay items that exist but in units that do not convert
}

interface Family {
  key: string;
  label: string;
  group: WorkGroup;
  elements: number[];
  cs: Record<2 | 3 | 4, Rule>;
}

const FAMILIES: Family[] = [
  {
    key: "deck-concrete",
    label: "Concrete deck or slab",
    group: "deck",
    elements: [12, 13, 15, 16, 38],
    cs: {
      2: { treatment: "Seal cracks; apply deck sealer", crew: "In-house", season: SEASON.inHouseWinter },
      3: { treatment: "Partial-depth patch", crew: "In-house", season: SEASON.inHouseWinter, other: ["127.41", "909.5"] },
      4: {
        treatment: "Full-depth repair or deck replacement",
        crew: "Contractor",
        season: SEASON.contractConcrete,
        pay: "127.4",
        basis: "Deck excavation only",
      },
    },
  },
  {
    key: "deck-grid",
    label: "Steel grid deck",
    group: "deck",
    elements: [28, 29],
    cs: {
      2: { treatment: "Clean, spot paint, re-weld bars", crew: "None listed", season: SEASON.paint },
      3: { treatment: "Repair or replace grid panels", crew: "Contractor", season: SEASON.none },
      4: { treatment: "Repair or replace grid panels", crew: "Contractor", season: SEASON.none },
    },
  },
  {
    key: "wearing-surface",
    label: "Wearing surface",
    group: "deck",
    elements: [510],
    cs: {
      2: { treatment: "Seal cracks, patch potholes", crew: "In-house", season: SEASON.hma },
      3: {
        treatment: "Mill and overlay with membrane",
        crew: "None listed",
        season: SEASON.hma,
        pay: "415.2",
        basis: "Milling only",
        other: ["450.601"],
      },
      4: {
        treatment: "Remove surface, repair deck, membrane and overlay",
        crew: "None listed",
        season: SEASON.hma,
        pay: "415.2",
        basis: "Milling only",
        other: ["450.601"],
      },
    },
  },
  {
    key: "joint",
    label: "Expansion joint",
    group: "joints",
    elements: [300, 301, 302, 303, 304, 305, 306],
    cs: {
      2: {
        treatment: "Clean and reseal",
        crew: "In-house",
        season: SEASON.joints,
        pay: "482.31",
        only: [301],
        basis: "Asphalt-plug style seal",
      },
      3: { treatment: "Replace gland or seal, patch headers", crew: "In-house", season: SEASON.joints },
      4: { treatment: "Replace or eliminate joint", crew: "Contractor", season: SEASON.contractConcrete },
    },
  },
  {
    key: "bearing",
    label: "Bearing",
    group: "superstructure",
    elements: [310, 311, 312, 313, 314, 315, 316],
    cs: {
      2: { treatment: "Clean, lubricate, paint", crew: "In-house", season: SEASON.spring },
      3: { treatment: "Reset or rehab bearing and anchor bolts", crew: "Contractor", season: SEASON.none, pay: "913.21" },
      4: {
        treatment: "Replace bearing (jack the superstructure)",
        crew: "Contractor",
        season: SEASON.none,
        pay: "106.88",
        basis: "Jacking and shoring only",
      },
    },
  },
  {
    key: "steel-super",
    label: "Steel superstructure",
    group: "superstructure",
    elements: [102, 107, 113, 120, 141, 152, 162],
    cs: {
      2: { treatment: "Spot clean and paint", crew: "None listed", season: SEASON.paint },
      3: {
        treatment: "Spot blast and paint; repair section loss",
        crew: "Contractor",
        season: SEASON.paint,
        other: ["107.97", "960.904"],
      },
      4: {
        treatment: "Strengthen or replace member after structural review",
        crew: "Contractor",
        season: SEASON.none,
        other: ["107.97", "960.904"],
      },
    },
  },
  {
    key: "concrete-super",
    label: "Concrete superstructure",
    group: "superstructure",
    elements: [104, 105, 109, 110, 115, 116, 144],
    cs: {
      2: { treatment: "Seal cracks, patch minor spalls", crew: "Contractor", season: SEASON.contractConcrete },
      3: { treatment: "Clean rebar, patch and seal", crew: "Contractor", season: SEASON.contractConcrete, other: ["909.5"] },
      4: { treatment: "Rehab or replace member", crew: "Contractor", season: SEASON.contractConcrete },
    },
  },
  {
    key: "concrete-sub",
    label: "Concrete substructure",
    group: "substructure",
    elements: [204, 205, 210, 211, 215, 218, 226, 227, 233, 234],
    cs: {
      2: { treatment: "Seal cracks, patch minor spalls", crew: "Contractor", season: SEASON.contractConcrete },
      3: {
        treatment: "Clean rebar, dowelled patch, seal",
        crew: "Contractor",
        season: SEASON.contractConcrete,
        other: ["909.5"],
      },
      4: { treatment: "Rehab, encase or replace unit", crew: "Contractor", season: SEASON.contractConcrete },
    },
  },
  {
    key: "steel-sub",
    label: "Steel substructure",
    group: "substructure",
    elements: [202, 207, 219, 225, 231],
    cs: {
      2: { treatment: "Spot clean and paint", crew: "None listed", season: SEASON.paint },
      3: { treatment: "Spot blast and paint, section repair", crew: "Contractor", season: SEASON.paint, other: ["960.904"] },
      4: { treatment: "Spot blast and paint, section repair", crew: "Contractor", season: SEASON.paint, other: ["960.904"] },
    },
  },
  {
    key: "masonry-sub",
    label: "Masonry substructure",
    group: "substructure",
    elements: [213, 217],
    cs: {
      2: { treatment: "Repoint, grout, reset stones", crew: "None listed", season: SEASON.none },
      3: { treatment: "Repoint, grout, reset stones", crew: "Contractor", season: SEASON.none },
      4: { treatment: "Stabilize, rehab or replace", crew: "Contractor", season: SEASON.none, other: ["953.12"] },
    },
  },
  {
    key: "railing-metal",
    label: "Metal bridge railing",
    group: "deck",
    elements: [330],
    cs: {
      2: { treatment: "Clean and coat, repair sections", crew: "In-house", season: SEASON.none },
      3: { treatment: "Clean and coat, repair sections", crew: "In-house", season: SEASON.none },
      4: { treatment: "Replace railing", crew: "In-house", season: SEASON.none },
    },
  },
  {
    key: "railing-concrete",
    label: "Concrete bridge railing",
    group: "deck",
    elements: [331],
    cs: {
      2: { treatment: "Seal cracks", crew: "In-house", season: SEASON.inHouseWinter },
      3: { treatment: "Clean rebar, patch", crew: "In-house", season: SEASON.inHouseWinter, other: ["909.5"] },
      4: {
        treatment: "Replace concrete barrier",
        crew: "In-house",
        season: SEASON.inHouseWinter,
        pay: "629.4",
        basis: "Median barrier price used as a proxy",
      },
    },
  },
  {
    key: "coating-steel",
    label: "Steel protective coating",
    group: "superstructure",
    elements: [515],
    cs: {
      2: { treatment: "Spot or zone paint", crew: "None listed", season: SEASON.paint },
      3: { treatment: "Zone or full clean and repaint", crew: "Contractor", season: SEASON.paint, other: ["961.201"] },
      4: { treatment: "Zone or full clean and repaint", crew: "Contractor", season: SEASON.paint, other: ["961.201"] },
    },
  },
  {
    key: "coating-concrete",
    label: "Concrete protective coating",
    group: "superstructure",
    elements: [521],
    cs: {
      2: { treatment: "Reapply sealer or coating", crew: "None listed", season: SEASON.dry },
      3: { treatment: "Reapply sealer or coating", crew: "None listed", season: SEASON.dry },
      4: { treatment: "Reapply sealer or coating", crew: "None listed", season: SEASON.dry },
    },
  },
];

const FAMILY_BY_ELEMENT = new Map<number, Family>();
for (const f of FAMILIES) for (const e of f.elements) FAMILY_BY_ELEMENT.set(e, f);

// SNBIBE Table 1 units: EA for columns, piles, bearings and gusset plates; SF for decks,
// slabs, wearing surfaces and coatings; LF for the rest.
const EA = new Set([162, 202, 203, 204, 205, 206, 207, 225, 226, 227, 228, 229, 310, 311, 312, 313, 314, 315, 316]);
const SF = new Set([12, 13, 15, 16, 28, 29, 30, 31, 38, 54, 60, 65, 510, 515, 521]);
export function elementUnit(no: number): ElementUnit {
  if (EA.has(no)) return "EA";
  if (SF.has(no)) return "SF";
  return "LF";
}

/** Exact conversions only (09-treatment-matrix.md, Method step 3). */
function convert(unit: ElementUnit, pay: PayUnit): number | null {
  if (unit === "SF" && pay === "SY") return 1 / 9;
  if (unit === "LF" && pay === "FT") return 1;
  if (unit === "EA" && pay === "EA") return 1;
  return null;
}

function groupFor(no: number, parent: number | null): WorkGroup {
  if (parent != null) {
    const pf = FAMILY_BY_ELEMENT.get(parent);
    if (pf) return pf.group;
  }
  const f = FAMILY_BY_ELEMENT.get(no);
  if (f) return f.group;
  if (no < 100 || (no >= 330 && no < 340)) return "deck";
  if (no >= 300 && no < 310) return "joints";
  if (no < 200 || (no >= 310 && no < 320)) return "superstructure";
  return "substructure";
}

export interface Price {
  cost: number;
  pay: PayItem;
  basis?: string;
}

export interface ElementTreatment {
  key: string;
  group: WorkGroup;
  elementNo: number;
  elementName: string;
  parentElementNo: number | null;
  cs: 2 | 3 | 4;
  qty: number;
  share: number; // of the element's total quantity, 0..1
  unit: ElementUnit;
  treatment: string;
  note?: string;
  crew: Crew;
  season: Season;
  price: Price | null;
  unpricedReason: string | null;
}

/** 06/08 research: past about 15–20% deteriorated deck area, patching stops paying off. */
const PATCH_LIMIT = 0.15;

export function elementTreatments(elements: ElementRow[]): ElementTreatment[] {
  const out: ElementTreatment[] = [];
  for (const e of elements) {
    const fam = FAMILY_BY_ELEMENT.get(e.elementNo);
    const unit = elementUnit(e.elementNo);
    const total = e.totalQty || e.cs1 + e.cs2 + e.cs3 + e.cs4 || 1;
    const badShare = (e.cs3 + e.cs4) / total;
    for (const cs of [4, 3, 2] as const) {
      const qty = cs === 4 ? e.cs4 : cs === 3 ? e.cs3 : e.cs2;
      if (!qty) continue;
      let rule: Rule | undefined = fam?.cs[cs];
      let note: string | undefined;
      if (fam?.key === "deck-concrete" && cs === 3 && badShare >= PATCH_LIMIT) {
        rule = {
          treatment: "Overlay or deck rehabilitation instead of patching",
          crew: "Contractor",
          season: SEASON.contractConcrete,
        };
        note = `${Math.round(badShare * 100)}% of the deck is CS3 or CS4. Past about 15–20%, patching and sealing stop paying off.`;
      }
      if (fam?.key === "joint" && cs >= 3) {
        note = "Leaking joints let salt water reach the bearings, seats and beam ends below. Fix joints first.";
      }
      const name = e.name || `Element ${e.elementNo}`;
      const base = {
        key: `${e.elementNo}-${e.parentElementNo ?? "x"}-${cs}`,
        group: groupFor(e.elementNo, e.parentElementNo),
        elementNo: e.elementNo,
        elementName: name,
        parentElementNo: e.parentElementNo,
        cs,
        qty,
        share: qty / total,
        unit,
        note,
      };
      if (!rule) {
        out.push({
          ...base,
          treatment: "Review at next inspection: element not in the treatment matrix",
          crew: "None listed",
          season: SEASON.none,
          price: null,
          unpricedReason: "Not priced: no matching MassDOT pay item",
        });
        continue;
      }
      let price: Price | null = null;
      let unpricedReason: string | null = null;
      const pay = rule.pay && (!rule.only || rule.only.includes(e.elementNo)) ? PAY_ITEMS[rule.pay] : undefined;
      const factor = pay ? convert(unit, pay.unit) : null;
      if (pay && factor != null) {
        price = { cost: Math.round(qty * factor * pay.price), pay, basis: rule.basis };
      } else {
        const others = [...(rule.other ?? []), ...(pay ? [pay.item] : [])]
          .map((i) => PAY_ITEMS[i])
          .filter(Boolean);
        unpricedReason = others.length
          ? `Not priced: no matching MassDOT pay item in ${unit} (${others.map((p) => `${p.item} is per ${p.unit}`).join(", ")})`
          : "Not priced: no matching MassDOT pay item";
      }
      out.push({ ...base, treatment: rule.treatment, crew: rule.crew, season: rule.season, price, unpricedReason });
    }
  }
  const g = (t: ElementTreatment) => GROUP_ORDER.indexOf(t.group);
  return out.sort((a, b) => g(a) - g(b) || b.cs - a.cs || (b.price?.cost ?? 0) - (a.price?.cost ?? 0) || b.qty - a.qty);
}

// ---------------------------------------------------------------- cyclical preservation

export interface CyclicalItem {
  key: string;
  group: WorkGroup;
  work: string;
  interval: string;
  why: string;
  crew: Crew;
  season: Season;
  source: string;
}

export function cyclicalItems(input: {
  deck: number | null;
  substructure: number | null;
  adt: number | null;
  overWater: boolean;
  hasBearings: boolean | null; // null = no element data
  concreteDeck: boolean | null; // null = no element data
  wearingSurface: boolean; // element 510 on file
}): CyclicalItem[] {
  const items: CyclicalItem[] = [
    {
      key: "flush",
      group: "joints",
      work: "Wash the deck, flush drains and scuppers, clean joints, wash seats and beam ends",
      interval: "Every year",
      why: input.overWater
        ? "Removes de-icing salt before it reaches steel and rebar. Over water: washing may need an environmental permit, so allow lead time."
        : "Removes de-icing salt before it reaches steel and rebar.",
      crew: "In-house",
      season: SEASON.spring,
      source: "FHWA BPG 2018 Table 2; FHWA-HIF-23-064; NYSDOT 2008",
    },
  ];
  if (input.deck != null && input.deck >= 6 && input.concreteDeck !== false) {
    const adt = input.adt ?? 0;
    const years = adt >= 7500 ? 3 : adt < 2500 ? 5 : 4;
    items.push({
      key: "seal",
      group: "deck",
      work: "Apply penetrating deck sealer (silane or siloxane)",
      interval: `Every ${years} years (ADT ${adt >= 7500 ? "7,500 or more" : adt < 2500 ? "under 2,500" : "2,500 to 7,499"})`,
      why:
        `Deck rated ${input.deck}. Seal only while the deck is 6 or better; sealed decks stayed 4.6–7.6 years longer in each rating in Wisconsin data.` +
        (input.wearingSurface
          ? " This deck has a wearing surface (element 510). Sealer goes on bare concrete, so check what is exposed first."
          : ""),
      crew: "None listed",
      season: SEASON.dry,
      source: "WisDOT 0092-12-06 (2016); Bektaş et al. 2020; FHWA-HIF-23-064",
    });
  }
  if (input.hasBearings !== false) {
    items.push({
      key: "bearings",
      group: "superstructure",
      work: input.hasBearings ? "Clean and lubricate bearings" : "Clean and lubricate steel bearings, where present",
      interval: "Every 4 years",
      why: "Keeps rocker, roller and sliding bearings free to move.",
      crew: "In-house",
      season: SEASON.spring,
      source: "NYSDOT 2008; KTC-16-22",
    });
  }
  if (input.substructure != null && input.substructure >= 6) {
    items.push({
      key: "seal-sub",
      group: "substructure",
      work: "Seal concrete substructure (seats, caps, pier faces)",
      interval: "Every 6 years",
      why: `Substructure rated ${input.substructure}, so sealing still protects it.`,
      crew: "None listed",
      season: SEASON.dry,
      source: "NYSDOT 2008",
    });
  }
  return items;
}

// ---------------------------------------------------------------- rehab vs replace

/** FHWA Bridge Replacement Unit Costs 2025, Massachusetts, USD per ft² of deck. */
export const FHWA_MA_UNIT_COST = { nhs: 1306, nonNhs: 981 } as const;
/** FHWA costs rehabilitation at 68% of replacement (07-rehab-replace.md). */
export const REHAB_RATIO = 0.68;
const M2_TO_FT2 = 10.7639;

export function rehabVsReplace(deckAreaM2: number | null, nhs: boolean) {
  if (deckAreaM2 == null || deckAreaM2 <= 0) return null;
  const ft2 = deckAreaM2 * M2_TO_FT2;
  const unit = nhs ? FHWA_MA_UNIT_COST.nhs : FHWA_MA_UNIT_COST.nonNhs;
  const replace = ft2 * unit;
  return { ft2, unit, replace, rehab: replace * REHAB_RATIO };
}
