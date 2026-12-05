// buildWorkflow(bridgeDetail, context) -> Workflow. Pure and deterministic: no
// I/O, no clock (the as-of date comes in through the context), no randomness.
// Every step cites the data column, table, report or rule behind it.
import { ACTION_BANDS, actionBand, urgentFlags } from "@/lib/actions";
import { reportUrl } from "@/lib/reports";
import type { BridgeSummary, ElementRow, InspectionReport, StormEvent, WorkOrder } from "@/lib/types";
import {
  PAY_ITEMS,
  cyclicalItems,
  elementTreatments,
  rehabVsReplace,
  type ElementTreatment,
} from "@/components/bridge-detail/treatments";
import {
  addDays,
  endOfBlackout,
  formatDay,
  formatRange,
  isoOf,
  maxIso,
  parseSeasonRange,
  workWindow,
} from "./calendar";
import {
  BID_TABS,
  COST_PER_VEH_KM,
  DATA,
  DONE_LOOKBACK_DAYS,
  HMA_BLACKOUT,
  PAINT_SEASON,
  SMALL_BRIDGE_SPAN_M,
  SPRING_START,
  SRC,
  TEMPLATE,
  WINDOW_WORKDAYS,
  crewsForDistrict,
  hasSkill,
  isMunicipal,
  isSuffolk,
  type Skill,
} from "./rules";
import type { Skill as SimSkill } from "@/lib/sim/types";
import type {
  BlockCode,
  CitationTopic,
  ClosureKind,
  CrewWork,
  CrewRecord,
  Due,
  Owner,
  Stage,
  Step,
  StepItem,
  StepStatus,
  StepTag,
  Urgency,
  Workflow,
  WorkflowContext,
} from "./types";

export interface WorkflowInput {
  bridge: BridgeSummary;
  elements: ElementRow[];
  workOrders: WorkOrder[];
  storms: StormEvent[];
  reports: InspectionReport[];
}

// ------------------------------------------------------------------ owners

const DBE: Owner = { role: "District Bridge Engineer", label: "District Bridge Engineer" };
const INSPECTION: Owner = { role: "Bridge Inspection team", label: "Bridge Inspection team" };
const TRAFFIC: Owner = { role: "Traffic/Permits", label: "Traffic/Permits" };

function crewOwner(c: CrewRecord): Owner {
  return {
    role: c.contractor ? "Contractor" : "Crew",
    label: `${c.contractor ? "Contractor" : "Crew"} ${c.crew}`,
    crewId: c.crew,
    simulated: true,
    ...(c.assumed ? { assumed: true } : {}),
  };
}

// ------------------------------------------------------------------ work items

type Route = "inhouse" | "contract";
type Closure = ClosureKind;

const CLOSURE_RANK: Record<Closure, number> = { under: 0, "lane-offpeak": 1, "lane-staged": 2, full: 3 };
const CLOSURE_TEXT: Record<Closure, string> = {
  under: "a shoulder or under-bridge work zone",
  "lane-offpeak": "a single-lane closure (weekdays 9:00 to 3:30)",
  "lane-staged": "staged lane closures",
  full: "a full closure with a signed detour, or staged construction",
};
/** Closure names the /live work-zone view understands. */
const LIVE_CLOSURE: Record<Closure, string | null> = {
  under: null,
  "lane-offpeak": "one-lane",
  "lane-staged": "half-width",
  full: "full",
};
const CLOSURE_WHY: Record<Closure, string> = {
  under: "The work sits below the deck or on the shoulder, so travel lanes can stay open.",
  "lane-offpeak": "Deck, joint, railing and drain work takes one lane; MassDOT allows weekday lane closures 9:00 to 3:30 and no work around holidays.",
  "lane-staged": "Contract repairs to the deck, joints, bearings or beams take lanes for days at a time, so stage them to keep a lane open each way where the width allows.",
  full: "Rehabilitation or replacement closes the bridge or works in stages; accelerated (weekend) construction pays off where road-user cost is high.",
};

interface WorkItem {
  /** Unique within the bridge; becomes the dispatch job key. */
  key: string;
  /** Crew hours (Assumed): CS4 48, CS3 24, CS2 12; cyclical work by type. */
  hours: number;
  /** Risk reduction per unit of probability (Assumed). */
  effect: number;
  stream: "preservation" | "repair";
  label: string;
  qty?: string;
  cost: number | null;
  note?: string;
  skill: Skill | null;
  route: Route;
  routeNote?: string;
  winter: boolean; // in-house deck concrete or joint work (crew calendar)
  spring: boolean;
  hma: boolean;
  paint: boolean;
  payItems: string[];
  closure: Closure;
  done?: string;
  /** Cyclical work only: false when the cycle is not due this year (stagger, Assumed). */
  cycleDue?: boolean;
}

/** Crew hours per cyclical job (Assumed). */
const CYCLE_HOURS: Record<string, number> = { flush: 6, seal: 16, bearings: 10, "seal-sub": 16 };
const CYCLE_EFFECT: Record<string, number> = { flush: 0.06, seal: 0.12, bearings: 0.08, "seal-sub": 0.08 };
/** Cycle length in years (Assumed; treatments.ts gives the intervals). */
const CYCLE_YEARS: Record<string, number> = { flush: 1, seal: 4, bearings: 4, "seal-sub": 6 };

/** Stable 0..1 hash, used to stagger multi-year cycles across bridges (Assumed). */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}
function cycleDue(bridgeId: string, key: string): boolean {
  const years = CYCLE_YEARS[key] ?? 1;
  return years <= 1 || hash01(`${bridgeId}|${key}`) < 1 / years;
}

const WI_SKILL: Record<Skill, SimSkill> = {
  joints: "joints",
  "deck patching": "deck",
  drains: "drains",
  railing: "railing",
  "bearings cleaning": "bearings",
  signs: "signs",
};

/** One dispatch job per open work item. */
function crewWork(i: WorkItem): CrewWork {
  const contract = i.route === "contract";
  // Contractors hold every skill; work no crew lists is specialty (coatings) or structural.
  const skill: SimSkill = i.skill ? WI_SKILL[i.skill] : /seal|coat|paint|overlay/i.test(i.label) ? "specialty" : "structural";
  const live = i.closure === "under" ? "none" : i.closure === "full" ? "full" : "lane";
  return {
    key: i.key,
    label: i.label,
    skill,
    estHours: i.hours,
    gate: i.paint ? "warm" : /seal/i.test(i.label) ? "dry" : "any",
    winterWork: i.winter || (!contract && (i.skill === "joints" || i.skill === "deck patching")),
    closure: live,
    cost: i.cost,
    costBasis: i.note ?? null,
    stream: i.stream,
    source: i.key.startsWith("cy-") ? "preservation" : "treatment",
    effect: i.effect,
    earliestMonth: i.spring ? SPRING_START[0] : i.paint ? 4 : null,
    due: null,
    preferredCrew: null,
    note: i.routeNote ?? null,
    simulated: false,
    assumed: true,
  };
}

/** Work order type -> dispatch job shape (Simulated work orders; closure and gate Assumed). */
const WO_WORK: [RegExp, Pick<CrewWork, "skill" | "gate" | "closure" | "winterWork" | "stream" | "effect">][] = [
  [/drain|scupper/i, { skill: "drains", gate: "any", closure: "lane", winterWork: false, stream: "preservation", effect: 0.08 }],
  [/sweep/i, { skill: "drains", gate: "any", closure: "lane", winterWork: false, stream: "preservation", effect: 0.06 }],
  [/pothole/i, { skill: "deck", gate: "any", closure: "lane", winterWork: false, stream: "repair", effect: 0.15 }],
  [/graffiti/i, { skill: "upkeep", gate: "dry", closure: "none", winterWork: false, stream: "preservation", effect: 0.01 }],
  [/joint/i, { skill: "joints", gate: "dry", closure: "lane", winterWork: true, stream: "preservation", effect: 0.2 }],
  [/guardrail|railing/i, { skill: "railing", gate: "any", closure: "lane", winterWork: false, stream: "safety", effect: 0.25 }],
  [/piers|upstream/i, { skill: "upkeep", gate: "any", closure: "none", winterWork: false, stream: "preservation", effect: 0.12 }],
  [/deck cracks/i, { skill: "deck", gate: "dry", closure: "lane", winterWork: true, stream: "preservation", effect: 0.15 }],
  [/sign/i, { skill: "signs", gate: "any", closure: "lane", winterWork: false, stream: "safety", effect: 0.2 }],
  [/bearing/i, { skill: "bearings", gate: "any", closure: "none", winterWork: false, stream: "preservation", effect: 0.1 }],
  [/spot-paint/i, { skill: "upkeep", gate: "warm", closure: "none", winterWork: false, stream: "preservation", effect: 0.1 }],
  [/vegetation/i, { skill: "upkeep", gate: "any", closure: "none", winterWork: false, stream: "preservation", effect: 0.03 }],
  [/shoring/i, { skill: "structural", gate: "any", closure: "full", winterWork: false, stream: "safety", effect: 0.9 }],
];

function woWork(w: WorkOrder): CrewWork | null {
  const rule = WO_WORK.find(([re]) => re.test(w.workType))?.[1];
  if (!rule) return null;
  return {
    key: `wo-${w.id}`,
    label: w.workType,
    ...rule,
    stream: w.category === "Emergency" ? "safety" : rule.stream,
    estHours: w.estHours ?? 8,
    cost: null,
    costBasis: null,
    source: "work-order",
    earliestMonth: null,
    due: null,
    preferredCrew: w.crew || null,
    note: `${w.status} since ${w.opened}`,
    simulated: true,
    assumed: false,
  };
}

function skillFor(t: ElementTreatment): Skill | null {
  const n = t.elementNo;
  if (n >= 300 && n <= 306) return t.cs === 4 ? null : "joints";
  if ([12, 13, 15, 16, 38, 510].includes(n)) return "deck patching";
  if (n === 330 || n === 331) return "railing";
  if (n >= 310 && n <= 316) return t.cs === 2 ? "bearings cleaning" : null;
  return null;
}

function closureFor(t: ElementTreatment, route: Route): Closure {
  if (t.group === "substructure") return "under";
  if (t.elementNo >= 310 && t.elementNo <= 316) return t.cs === 2 ? "under" : "lane-staged";
  if (t.group === "superstructure") return t.elementNo === 515 || t.elementNo === 521 ? "under" : "lane-staged";
  return route === "inhouse" ? "lane-offpeak" : "lane-staged";
}

function fromTreatment(t: ElementTreatment, inHouse: CrewRecord[]): WorkItem {
  const skill = skillFor(t);
  const crewCan = skill != null && inHouse.some((c) => hasSkill(c, skill));
  const route: Route = t.crew === "In-house" && crewCan ? "inhouse" : "contract";
  let routeNote: string | undefined;
  if (route === "contract" && t.crew === "None listed") routeNote = "No crew lists this skill, so it goes to the contractor (Assumed)";
  else if (route === "contract" && t.crew === "In-house") routeNote = "No in-house crew in this district, so it goes to the contractor";
  const season = t.season.text;
  const pay = t.price?.pay.item;
  return {
    key: `tr-${t.key}`,
    hours: t.cs === 4 ? 48 : t.cs === 3 ? 24 : 12,
    effect: t.cs === 4 ? 0.6 : t.cs === 3 ? 0.4 : 0.2,
    stream: t.cs === 2 ? "preservation" : "repair",
    label: `${t.treatment}: ${t.elementName} (element ${t.elementNo}), CS${t.cs}`,
    qty: `${Math.round(t.qty).toLocaleString("en-US")} ${t.unit}`,
    cost: t.price?.cost ?? null,
    note: t.price ? (t.price.basis ? `${t.price.basis}; item ${pay}` : `Item ${pay}`) : (t.unpricedReason ?? "Unpriced"),
    skill,
    route,
    routeNote,
    winter: route === "inhouse" && t.season.simulated,
    spring: season.startsWith("Spring"),
    hma: season.includes("HMA"),
    paint: season.includes("45 °F"),
    payItems: pay ? [pay] : [],
    closure: closureFor(t, route),
  };
}

function recentlyClosed(wos: WorkOrder[], match: RegExp, asOf: string, days: number): WorkOrder | null {
  const since = addDays(asOf, -days);
  return (
    wos.find((w) => w.status === "Closed" && w.closed != null && w.closed >= since && w.closed <= asOf && match.test(w.workType)) ??
    null
  );
}

const WO_SKILL: [RegExp, Skill][] = [
  [/joint/i, "joints"],
  [/pothole|deck crack/i, "deck patching"],
  [/drain|sweep/i, "drains"],
  [/guardrail|railing/i, "railing"],
  [/bearing/i, "bearings cleaning"],
  [/sign/i, "signs"],
];

function woSkill(w: WorkOrder): Skill | null {
  return WO_SKILL.find(([re]) => re.test(w.workType))?.[1] ?? null;
}

// ------------------------------------------------------------------ helpers

const due = (date: string | null, text: string, extra?: Partial<Due>): Due => ({ date, text, ...extra });
const ready: StepStatus = { kind: "ready" };
const blocked = (code: BlockCode, text: string, until?: string): StepStatus => ({ kind: "blocked", code, text, until });

function money(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function monthYear(iso: string | null): string {
  if (!iso) return "an unknown date";
  return formatDay(iso).replace(/ \d+,/, "");
}

/** Earliest start for a package: crew booking, then the seasons its items need. */
function earliestStart(
  asOf: string,
  crew: CrewRecord | null,
  items: WorkItem[],
): { start: string; code: BlockCode | null; reason: string | null } {
  let start = asOf;
  let code: BlockCode | null = null;
  let reason: string | null = null;
  const bump = (d: string | null, c: BlockCode, r: string) => {
    if (d && d > start) {
      start = d;
      code = c;
      reason = r;
    }
  };
  if (crew?.bookedThrough) {
    bump(
      addDays(crew.bookedThrough, 1),
      crew.contractor ? "contractor-booked" : "crew-booked",
      `${crew.crew} is booked through ${formatDay(crew.bookedThrough)} (Simulated).`,
    );
  }
  // Seasons are checked against the date reached so far, so a booking that ends in winter still waits.
  const winter = crew && !crew.contractor ? parseSeasonRange(crew.winterRestriction) : null;
  if (winter && items.some((i) => i.winter)) {
    bump(endOfBlackout(start, winter), "winter", `${crew!.winterRestriction} (Simulated crew calendar).`);
  }
  if (items.some((i) => i.spring)) {
    const y = Number(start.slice(0, 4));
    const spring = isoOf(y, SPRING_START[0], SPRING_START[1]);
    if (start.slice(5) < spring.slice(5)) bump(spring, "season", "Washing and bearing cleaning wait for the end of the salting season, from Apr 1 (Assumed).");
  }
  if (items.some((i) => i.hma)) bump(endOfBlackout(start, HMA_BLACKOUT), "season", "No HMA paving Nov 15 to Apr 1 (MassDOT standard calendars).");
  if (items.some((i) => i.paint)) bump(endOfBlackout(start, PAINT_SEASON), "season", "Painting needs 45 °F or warmer: Apr 15 to Oct 15 (Assumed).");
  return { start, code, reason };
}

const TOPIC_BY_PREFIX: [string, CitationTopic][] = [
  ["safety-notify", "critical-finding"],
  ["safety-special", "critical-finding"],
  ["safety-posting", "load-posting"],
  ["safety-signs", "load-posting"],
  ["safety-closure", "closure"],
  ["safety-shoring", "closure"],
  ["safety-temp", "closure"],
  ["safety-scour", "scour"],
  ["insp-flood", "scour"],
  ["insp-routine", "inspection-frequency"],
  ["insp-interval", "inspection-frequency"],
  ["insp-report", "report-review"],
  ["scope", "treatment"],
  ["traffic", "traffic"],
  ["res", "crew"],
  ["proc-contract", "unit-prices"],
  ["proc", "schedule"],
  ["exec", "crew"],
  ["close", "close-out"],
];

// ------------------------------------------------------------------ build

export function buildWorkflow(input: WorkflowInput, ctx: WorkflowContext): Workflow {
  const { bridge: b, elements, workOrders, storms, reports } = input;
  const { asOf, nbi } = ctx;
  const steps: Step[] = [];
  const add = (s: Step) => {
    steps.push(s);
    return s.id;
  };
  const suffolk = isSuffolk(nbi);
  const municipal = isMunicipal(nbi);
  const band = actionBand(b);
  const flags = urgentFlags(b);
  const scourNow = b.scourCode === "0" || b.scourCode === "1" || b.scourCode === "2";
  const se = b.structuralEval;
  const capital = band === "rehab" || b.postingStatus === "K" || (se != null && se <= 2);
  const { inHouse, contractor, note: districtNote } = crewsForDistrict(ctx.crews, nbi.district);
  const nbiSrc = (cols: string) => DATA.bridges(cols);

  // ---------------------------------------------------------------- 1. Safety now
  if (flags.length) {
    const code = b.postingStatus;
    const week = addDays(asOf, 7);
    if (code === "K") {
      add({
        id: "safety-closure",
        stage: "safety",
        title: "Confirm the closure barriers and detour signs are in place",
        owner: INSPECTION,
        due: due(week, `By ${formatDay(week)}`, { assumed: true }),
        status: ready,
        why: "Item 41 is K (closed to all traffic); barricades have to stay effective until the bridge is fixed, on a check schedule the DBIE sets with the District Bridge Engineer.",
        sources: [nbiSrc("OPEN_CLOSED_POSTED_041"), SRC.cgItem41, SRC.barricades],
      });
    } else if (code === "P" || code === "R") {
      add({
        id: "safety-posting",
        stage: "safety",
        title: "Confirm load posting signs are in place",
        owner: INSPECTION,
        due: due(week, `By ${formatDay(week)}`, { assumed: true }),
        status: ready,
        why: `Item 41 is ${code} (${b.postingLabel.toLowerCase()}); at-bridge and advance signs must be up and match the rating, with load signs at least 100 ft from the bridge and no side street in between.`,
        sources: [nbiSrc("OPEN_CLOSED_POSTED_041"), SRC.weightPosting, SRC.item41],
      });
    } else if (code === "B") {
      const d30 = addDays(asOf, 30);
      add({
        id: "safety-signs",
        stage: "safety",
        title: "Put up the load posting signs",
        owner: TRAFFIC,
        due: due(d30, `By ${formatDay(d30)}`),
        status: ready,
        why: "Item 41 is B: a posting is recommended but the signs are not all in place, and a rating's posting has to be signed within 30 days.",
        sources: [nbiSrc("OPEN_CLOSED_POSTED_041"), SRC.posting30, SRC.item41],
      });
    } else if (code === "D") {
      add({
        id: "safety-shoring",
        stage: "safety",
        title: "Check the temporary shoring has not moved",
        owner: INSPECTION,
        due: due(week, `By ${formatDay(week)}`, { assumed: true }),
        status: ready,
        why: "Item 41 is D: the bridge is open only because of temporary shoring, so it needs a set check schedule until the repair is made.",
        sources: [nbiSrc("OPEN_CLOSED_POSTED_041"), SRC.cgItem41, SRC.barricades],
      });
    } else if (code === "E") {
      add({
        id: "safety-temp",
        stage: "safety",
        title: "Inspect the temporary structure carrying traffic",
        owner: INSPECTION,
        due: due(week, `By ${formatDay(week)}`, { assumed: true }),
        status: ready,
        why: "Item 41 is E: a temporary structure carries legal loads while the original bridge is closed.",
        sources: [nbiSrc("OPEN_CLOSED_POSTED_041"), SRC.cgItem41, SRC.barricades],
      });
    }
    if (se != null && se <= 2) {
      add({
        id: "safety-notify-dbe",
        stage: "safety",
        title: municipal
          ? "Notify the District Bridge Engineer and the town of the structural evaluation"
          : "Notify the District Bridge Engineer of the structural evaluation",
        owner: INSPECTION,
        due: due(asOf, "Now"),
        status: ready,
        why: `Item 67 is ${se}${se === 2 ? ", which FHWA codes as basically intolerable with high priority of replacement" : se === 0 ? ", the code for a closed bridge" : ""}; the handbook treats a critical finding as Immediate: the DBIE tells the District Bridge Engineer at once${municipal ? ", and the town's officials because the town owns it" : ""}.`,
        sources: [
          nbiSrc("STRUCTURAL_EVAL_067"),
          SRC.cgItem67,
          SRC.criticalNotify,
          ...(municipal ? [SRC.criticalMunicipal] : []),
          SRC.urgencyCodes,
        ],
      });
      const nextMonth = isoOf(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)) + 1, 1);
      const by = [nextMonth, addDays(asOf, 30)].sort()[0];
      add({
        id: "safety-special-insp",
        stage: "safety",
        title: "Schedule a special member inspection",
        owner: INSPECTION,
        due: due(by, `By ${formatDay(by)}`),
        status: ready,
        why: "Special member inspections take top priority at the start of the month, and the follow-up on a critical finding is due no later than one month after it is reported.",
        sources: [SRC.specialMember, SRC.criticalFollowUp],
      });
    }
    if (b.scourCritical) {
      const recent = storms.length > 0;
      const by = recent ? addDays(asOf, 7) : b.nextInspectionDue;
      add({
        id: "safety-scour",
        stage: "safety",
        title: scourNow ? "Put the scour Plan of Action into effect" : "Confirm the scour Plan of Action and take stream-bed profiles",
        owner: INSPECTION,
        due: due(by ?? null, by ? `By ${formatDay(by)}` : "With the next inspection", recent ? { assumed: true } : {}),
        status: ready,
        why: `Item 113 is ${b.scourCode}, so the foundations are scour critical${scourNow ? " and FHWA calls for countermeasures now" : ""}; stream-bed profiles at both fascias feed the Plan of Action${recent ? `, and ${storms.length} flood or heavy-rain event${storms.length > 1 ? "s have" : " has"} hit the county since the last inspection` : ""}.`,
        sources: [nbiSrc("SCOUR_CRITICAL_113"), SRC.scourPoa, SRC.cgItem113, ...(recent ? [DATA.storms()] : [])],
      });
    }
  }

  // ---------------------------------------------------------------- 2. Inspection
  if (b.nextInspectionDue && b.lastInspection) {
    const overdue = b.nextInspectionDue < asOf;
    add({
      id: "insp-routine",
      stage: "inspection",
      title: overdue ? "Schedule the overdue routine inspection" : "Schedule the next routine inspection",
      owner: INSPECTION,
      due: due(b.nextInspectionDue, overdue ? `Overdue since ${formatDay(b.nextInspectionDue)}` : `By ${formatDay(b.nextInspectionDue)}`, {
        overdue,
      }),
      status: ready,
      why: `Last inspected ${monthYear(b.lastInspection)} on a ${b.inspectFreqMonths}-month interval (Item 91), so the next routine inspection ${overdue ? "was" : "is"} due ${monthYear(b.nextInspectionDue)}; plan it with the previous report, load rating and traffic set-up in hand.`,
      sources: [nbiSrc("DATE_OF_INSPECT_090, INSPECT_FREQ_MONTHS_091"), SRC.item91, SRC.cgItem91, SRC.planOfInspection],
      tags: overdue ? ["Overdue"] : undefined,
      // The inspection team inspects; a crew sets up access and traffic control (handbook §4.5.5; crew hours Assumed).
      work: [
        {
          key: "insp-access",
          label: overdue ? "Access and traffic control for the overdue routine inspection" : "Access and traffic control for the routine inspection",
          skill: "inspect",
          estHours: 4,
          gate: "any",
          winterWork: false,
          closure: "lane",
          cost: null,
          costBasis: null,
          stream: "safety",
          source: "inspection",
          effect: 0.15,
          earliestMonth: null,
          due: b.nextInspectionDue,
          preferredCrew: null,
          note: `Inspection due ${b.nextInspectionDue} (Item 91 frequency)`,
          simulated: false,
          assumed: true,
        },
      ],
    });
  } else {
    add({
      id: "insp-routine",
      stage: "inspection",
      title: "Confirm the last inspection date and interval",
      owner: INSPECTION,
      due: due(asOf, "Now"),
      status: blocked("data-gap", "Item 90 or Item 91 is missing, so the next inspection date cannot be set."),
      why: "The next routine inspection is the last inspection date plus the Item 91 interval, and one of them is blank.",
      sources: [nbiSrc("DATE_OF_INSPECT_090, INSPECT_FREQ_MONTHS_091"), SRC.item91],
    });
  }
  if (["P", "R", "B"].includes(b.postingStatus) && (b.inspectFreqMonths ?? 0) >= 24) {
    add({
      id: "insp-interval",
      stage: "inspection",
      title: "Review the 24-month interval for this posted bridge",
      owner: DBE,
      due: due(b.nextInspectionDue, b.nextInspectionDue ? `Before ${formatDay(b.nextInspectionDue)}` : "With the next inspection"),
      status: ready,
      why: `The bridge is ${b.postingLabel.toLowerCase()} but still on a ${b.inspectFreqMonths}-month interval; FHWA says posted, understrength bridges should be inspected substantially more often than the 24-month standard.`,
      sources: [nbiSrc("OPEN_CLOSED_POSTED_041, INSPECT_FREQ_MONTHS_091"), SRC.cgItem91],
    });
  }
  if (b.scourCritical && storms.length > 0) {
    const latest = storms[0];
    const by = addDays(asOf, 14);
    add({
      id: "insp-flood",
      stage: "inspection",
      title: "Inspect the foundations after the floods since the last inspection",
      owner: INSPECTION,
      due: due(by, `By ${formatDay(by)}`, { assumed: true }),
      status: ready,
      why: `${storms.length} flood or heavy-rain event${storms.length > 1 ? "s" : ""} in the county since ${monthYear(b.lastInspection)}, the latest on ${formatDay(latest.date)} (${latest.type}); scour critical bridges need a special inspection after floods.`,
      sources: [DATA.storms(), SRC.cgItem91, SRC.scourPoa],
    });
  }
  const report = reports[0];
  if (report) {
    const sim = report.source === "Simulated";
    const by = addDays(asOf, 14);
    add({
      id: "insp-report",
      stage: "inspection",
      title: "Review the latest inspection report",
      owner: DBE,
      due: due(by, `By ${formatDay(by)}`, { assumed: true }),
      status: ready,
      why: `The ${report.kind} report${report.date ? ` of ${formatDay(report.date)}` : ""} carries the deficiency codes and urgency the District Bridge Engineer acts on.`,
      sources: [
        {
          label: `${sim ? "Simulated" : "Public"} ${report.kind} report${report.date ? `, ${report.date}` : ""}`,
          kind: sim ? "simulated" : "report",
          ref: `data/bridges/docs/${report.file}`,
          href: report.url,
        },
        SRC.reportRouting,
        SRC.urgencyCodes,
      ],
      tags: sim ? ["Simulated"] : undefined,
    });
  } else {
    add({
      id: "insp-report",
      stage: "inspection",
      title: "Get the latest inspection report from 4D",
      owner: DBE,
      due: due(asOf, "Now"),
      status: blocked("no-report", "No inspection report for this bridge is in the document library."),
      why: "Deficiency codes and urgency live in the inspection report, and none is on file here for this bridge.",
      sources: [SRC.reportRouting, SRC.planOfInspection],
    });
  }

  // ---------------------------------------------------------------- 3. Scope
  let inhouseItems: WorkItem[] = [];
  let contractItems: WorkItem[] = [];
  let scopeInhouse: string | null = null;
  let scopeContract: string | null = null;
  let scopeCapital: string | null = null;

  if (!capital) {
    const treatments = elementTreatments(elements);
    const items = treatments.map((t) => fromTreatment(t, inHouse));
    const hasElements = elements.length > 0;
    const cyc = cyclicalItems({
      deck: b.deck,
      substructure: b.substructure,
      adt: b.adt,
      overWater: b.scourCode != null && b.scourCode !== "N",
      hasBearings: hasElements ? elements.some((e) => e.elementNo >= 310 && e.elementNo <= 316) : null,
      concreteDeck: hasElements ? elements.some((e) => [12, 13, 15, 16, 38].includes(e.elementNo)) : null,
      wearingSurface: elements.some((e) => e.elementNo === 510),
    });
    for (const c of cyc) {
      const skill: Skill | null = c.key === "flush" ? "drains" : c.key === "bearings" ? "bearings cleaning" : null;
      const crewCan = skill != null && inHouse.some((x) => hasSkill(x, skill));
      const route: Route = c.crew === "In-house" && crewCan ? "inhouse" : "contract";
      let doneWo: WorkOrder | null = null;
      if (c.key === "flush") doneWo = recentlyClosed(workOrders, /drain|sweep/i, asOf, DONE_LOOKBACK_DAYS.flush);
      if (c.key === "bearings") doneWo = recentlyClosed(workOrders, /bearing/i, asOf, DONE_LOOKBACK_DAYS.bearings);
      items.push({
        key: `cy-${c.key}`,
        hours: CYCLE_HOURS[c.key] ?? 8,
        effect: CYCLE_EFFECT[c.key] ?? 0.05,
        stream: "preservation",
        cycleDue: cycleDue(b.id, c.key),
        label: `${c.work} (${c.interval.toLowerCase()})`,
        cost: null,
        note: doneWo ? `Done: ${doneWo.id} closed ${formatDay(doneWo.closed)} (Simulated)` : "Cyclical; not priced",
        skill,
        route,
        routeNote: route === "contract" ? "No crew lists this skill, so it goes to the contractor (Assumed)" : undefined,
        winter: false,
        spring: c.season.text.startsWith("Spring"),
        hma: false,
        paint: false,
        payItems: [],
        closure: c.key === "bearings" || c.key === "seal-sub" ? "under" : "lane-offpeak",
        done: doneWo ? doneWo.id : undefined,
      });
    }
    inhouseItems = items.filter((i) => i.route === "inhouse");
    contractItems = items.filter((i) => i.route === "contract");

    if (!hasElements && band === "condition") {
      add({
        id: "scope-field",
        stage: "scope",
        title: "Scope the repairs in the field at the next inspection",
        owner: INSPECTION,
        due: due(null, "With the next routine inspection"),
        status: { kind: "waiting", on: "insp-routine", text: "Waits on the routine inspection." },
        why: `The lowest rating is ${b.lowestRating} (condition-based maintenance), but there is no element data for this bridge (FHWA collects it for NHS bridges only), so quantities have to come from the field.`,
        sources: [nbiSrc("LOWEST_RATING"), SRC.bands, SRC.elementUpdate],
      });
    }
  }
  if (scourNow) {
    contractItems.push({
      key: "scour",
      hours: 80,
      effect: 0.6,
      stream: "repair",
      label: "Install scour countermeasures (riprap or another HEC-23 measure), then reassess Item 113",
      cost: null,
      note: "Unpriced: no matching MassDOT pay item",
      skill: null,
      route: "contract",
      routeNote: "Scour countermeasures are on the crews' CANNOT_DO list (contract required)",
      winter: false,
      spring: false,
      hma: false,
      paint: false,
      payItems: [],
      closure: "under",
    });
  }

  const pkgSummary = (items: WorkItem[]) => {
    const priced = items.filter((i) => i.cost != null);
    const total = priced.reduce((s, i) => s + (i.cost ?? 0), 0);
    const unpriced = items.length - priced.length;
    return { total, unpriced, pricedCount: priced.length };
  };
  const toStepItems = (items: WorkItem[]): StepItem[] =>
    items.map((i) => ({
      label: i.label,
      qty: i.qty,
      cost: i.cost,
      note: [i.note, i.routeNote].filter(Boolean).join(". "),
      done: !!i.done,
    }));

  if (capital) {
    const rr = rehabVsReplace(b.deckArea, nbi.nhs);
    const reasons: string[] = [];
    if (band === "rehab") reasons.push(`the lowest rating is ${b.lowestRating}`);
    if (b.postingStatus === "K") reasons.push("the bridge is closed");
    if (se != null && se <= 2) reasons.push(`Item 67 is ${se}`);
    scopeCapital = add({
      id: "scope-capital",
      stage: "scope",
      title: "Put the bridge forward as a capital rehab or replace candidate",
      owner: DBE,
      due: due(addDays(asOf, 30), `By ${formatDay(addDays(asOf, 30))}`, { assumed: true }),
      status: ready,
      why: `${reasons.join(", ").replace(/^./, (c) => c.toUpperCase())}: at 4 or below FHWA moves a bridge from crew maintenance to rehabilitate or replace, chosen by life-cycle cost.`,
      sources: [
        nbiSrc("LOWEST_RATING, STRUCTURAL_EVAL_067, DECK_AREA"),
        SRC.bands,
        SRC.rehabReplace,
        SRC.sdReporting,
        ...(se != null && se <= 2 ? [SRC.cgItem67] : []),
      ],
      items: rr
        ? [
            {
              label: "Replace (FHWA 2025 Massachusetts unit cost)",
              qty: `${Math.round(rr.ft2).toLocaleString("en-US")} ft² at $${rr.unit}/ft²`,
              cost: Math.round(rr.replace),
            },
            { label: "Rehabilitate (68% of replacement)", qty: `${Math.round(rr.ft2).toLocaleString("en-US")} ft²`, cost: Math.round(rr.rehab) },
          ]
        : [{ label: "Deck area missing: cost not estimated", cost: null }],
    });
  }
  if (municipal && nbi.maxSpanM != null && nbi.maxSpanM >= SMALL_BRIDGE_SPAN_M.min && nbi.maxSpanM <= SMALL_BRIDGE_SPAN_M.max && band !== "cyclical") {
    add({
      id: "scope-small-bridge",
      stage: "scope",
      title: "Check the town's eligibility for the Small Bridge Program",
      owner: DBE,
      due: due(addDays(asOf, 30), `By ${formatDay(addDays(asOf, 30))}`, { assumed: true }),
      status: ready,
      why: `The town owns it and the longest span is ${(nbi.maxSpanM / 0.3048).toFixed(0)} ft, inside the program's 10 to 20 ft range: Phase 1 pays up to $100,000 for design and Phase 2 up to $500,000 for construction.`,
      sources: [nbiSrc("OWNER_022, MAX_SPAN_LEN_MT_048"), SRC.smallBridge],
    });
  }
  const allDone = (items: WorkItem[]) => items.length > 0 && items.every((i) => i.done);
  if (inhouseItems.length) {
    const s = pkgSummary(inhouseItems);
    const skills = [...new Set(inhouseItems.map((i) => i.skill).filter(Boolean))].join(", ");
    scopeInhouse = add({
      id: "scope-inhouse",
      stage: "scope",
      title: "Confirm the in-house work list and quantities",
      owner: DBE,
      due: due(addDays(asOf, 14), `By ${formatDay(addDays(asOf, 14))}`, { assumed: true }),
      status: allDone(inhouseItems)
        ? { kind: "done", text: "Every item has a work order closed in its cycle (Simulated)." }
        : ready,
      why: `${inhouseItems.length} item${inhouseItems.length > 1 ? "s" : ""} the district crews can do (${skills}): CS2 gets preservation and CS3 gets repair; ${s.pricedCount ? `${money(s.total)} priced at 2026 bid prices` : "none priced"}${s.unpriced ? `, ${s.unpriced} unpriced` : ""}.`,
      sources: [DATA.elements(), SRC.treatmentMatrix, SRC.bands],
      items: toStepItems(inhouseItems),
    });
  }
  if (contractItems.length) {
    const s = pkgSummary(contractItems);
    scopeContract = add({
      id: "scope-contract",
      stage: "scope",
      title: "Confirm the contract work list and quantities",
      owner: DBE,
      due: due(addDays(asOf, 14), `By ${formatDay(addDays(asOf, 14))}`, { assumed: true }),
      status: ready,
      why: `${contractItems.length} item${contractItems.length > 1 ? "s" : ""} need a contractor (CS4 rehab, structural, bearing or scour work, or skills no crew lists); ${s.pricedCount ? `${money(s.total)} priced` : "none priced"}${s.unpriced ? `, ${s.unpriced} unpriced` : ""}.`,
      sources: [DATA.elements(), SRC.treatmentMatrix, ...(scourNow ? [SRC.cgItem113] : [])],
      items: toStepItems(contractItems),
    });
  }

  // ---------------------------------------------------------------- 4. Traffic control
  const adtOk = b.adt != null && b.adt > 0;
  const detour = nbi.detourKm;
  const detourOk = detour != null && detour > 0 && detour < 199;
  // Full-closure road-user cost per day: the shared model when wired, else ADT x detour x rate (Assumed).
  const shared =
    adtOk && detourOk && ctx.roadUserCost
      ? ctx.roadUserCost({ adt: b.adt!, detourKm: detour!, closure: "full", truckPct: b.truckPct })
      : null;
  const roadUserCostPerDay = adtOk && detourOk ? (shared ?? Math.round(b.adt! * detour! * COST_PER_VEH_KM)) : null;
  const packages = [scopeInhouse && !allDone(inhouseItems), scopeContract, scopeCapital].some(Boolean);
  let trafficData: string | null = null;
  if (packages && (!adtOk || !detourOk)) {
    const gaps: string[] = [];
    if (!adtOk) gaps.push(`ADT is ${b.adt ?? "blank"}`);
    if (detour == null) gaps.push("the detour length is blank");
    else if (detour === 0) gaps.push("the detour is coded 0 (a bypass at the site), so the real detour is unknown");
    else if (detour >= 199) gaps.push("the detour is coded 199 (199 km or more, often a dead end)");
    trafficData = add({
      id: "traffic-data",
      stage: "traffic",
      title: "Confirm ADT and the detour length",
      owner: TRAFFIC,
      due: due(addDays(asOf, 14), `By ${formatDay(addDays(asOf, 14))}`, { assumed: true }),
      status: blocked("data-gap", `${gaps.join("; ")}.`.replace(/^./, (c) => c.toUpperCase())),
      why: "Road-user cost per day of closure is ADT times detour length, so neither can be unknown; with no current count the handbook calls for a manual count.",
      sources: [nbiSrc("ADT_029, DETOUR_KILOS_019"), SRC.cgItem19, SRC.adtCount],
    });
  }
  const rucText =
    roadUserCostPerDay != null
      ? shared != null
        ? `A full closure would cost road users about ${money(roadUserCostPerDay)} a day (${b.adt!.toLocaleString("en-US")} vehicles, ${detour} km detour; shared traffic cost model).`
        : `A full closure would cost road users about ${money(roadUserCostPerDay)} a day (${b.adt!.toLocaleString("en-US")} vehicles × ${detour} km × $${COST_PER_VEH_KM}/km, Assumed rate).`
      : "Road-user cost is unknown until ADT and the detour are confirmed.";

  // ---------------------------------------------------------------- 5. Resourcing (and windows)
  const crewWos = (crew: string) => workOrders.filter((w) => w.crew === crew).length;

  interface Booking {
    crew: CrewRecord;
    start: string;
    end: string;
    code: BlockCode | null;
    reason: string | null;
    skipped: { name: string; date: string }[];
  }
  let inhouseBooking: Booking | null = null;
  let contractBooking: Booking | null = null;
  let resInhouse: string | null = null;
  let resContract: string | null = null;

  const book = (crew: CrewRecord, items: WorkItem[]): Booking => {
    const e = earliestStart(asOf, crew, items);
    const w = workWindow(e.start, WINDOW_WORKDAYS, suffolk);
    return { crew, start: w.start, end: w.end, code: e.code, reason: e.reason, skipped: w.skipped };
  };

  const openInhouse = inhouseItems.filter((i) => !i.done);
  if (openInhouse.length && scopeInhouse) {
    const skills = [...new Set(openInhouse.map((i) => i.skill).filter((s): s is Skill => s != null))];
    const candidates = inHouse
      .filter((c) => skills.every((s) => hasSkill(c, s)))
      .sort(
        (x, y) =>
          crewWos(y.crew) - crewWos(x.crew) ||
          (x.bookedThrough ?? "").localeCompare(y.bookedThrough ?? "") ||
          Number(!!x.assumed) - Number(!!y.assumed) ||
          (y.hoursPerWeek ?? 0) - (x.hoursPerWeek ?? 0) ||
          x.crew.localeCompare(y.crew),
      );
    const crew = candidates[0];
    if (crew) {
      inhouseBooking = book(crew, openInhouse);
      const n = crewWos(crew.crew);
      const bk = inhouseBooking;
      resInhouse = add({
        id: "res-inhouse",
        stage: "resourcing",
        title: `Book ${crew.crew} for the in-house work`,
        owner: crewOwner(crew),
        due: due(bk.start, formatRange(bk.start, bk.end), { end: bk.end }),
        status: ready,
        why: `${crew.crew} lists ${skills.join(", ")} in CAN_DO${n ? ` and has done ${n} of this bridge's ${workOrders.length} past work orders` : ""}; the earliest window ${bk.reason ? `follows from: ${bk.reason}` : "is open now"}${crew.assumed ? ` ${crew.assumed}` : ""}`,
        sources: [
          DATA.crews(crew.crew),
          ...(n ? [DATA.workOrders(`${n} by ${crew.crew} on this bridge`)] : []),
          ...(openInhouse.some((i) => i.winter) ? [SRC.seasons] : []),
        ],
        tags: crew.assumed ? ["Simulated", "Assumed"] : ["Simulated"],
      });
    } else {
      // No in-house crew with the skills: everything goes to the contractor.
      contractItems.push(...openInhouse.map((i) => ({ ...i, route: "contract" as Route, routeNote: "No in-house crew in this district" })));
    }
  }

  if (contractItems.length && contractor) {
    contractBooking = book(contractor, contractItems);
    const bk = contractBooking;
    const refCrew = inHouse[0];
    resContract = add({
      id: "res-contract",
      stage: "resourcing",
      title: `Route the contract work to ${contractor.crew}`,
      owner: crewOwner(contractor),
      due: due(bk.start, formatRange(bk.start, bk.end), { end: bk.end }),
      status: ready,
      why: `${districtNote ?? `This work is on the crews' CANNOT_DO list or on no CAN_DO list, so it goes to the district's on-call contractor (${contractor.canDo.replace(/^On-call contract:\s*/i, "")}).`} Earliest window: ${bk.reason ?? "open now."}${contractor.winterRestriction ? ` ${contractor.winterRestriction}.` : ""}`,
      sources: [DATA.crews(contractor.crew), ...(refCrew ? [DATA.crews(`${refCrew.crew} (CANNOT_DO)`)] : [])],
      tags: districtNote ? ["Simulated", "Assumed"] : ["Simulated"],
    });
  }

  // Traffic plan per package (needs the window from resourcing).
  const trafficPlan = (pkg: "inhouse" | "contract" | "capital", items: WorkItem[], bk: Booking | null, after: string) => {
    const closure: Closure =
      pkg === "capital" ? "full" : items.reduce<Closure>((m, i) => (CLOSURE_RANK[i.closure] > CLOSURE_RANK[m] ? i.closure : m), "under");
    const what = pkg === "inhouse" ? "in-house work" : pkg === "contract" ? "contract work" : "construction";
    const hol = bk?.skipped.length
      ? ` Holiday blocks skipped in the window: ${bk.skipped.map((h) => `${h.name} (${formatDay(h.date)})`).join(", ")}.`
      : "";
    const byDate = bk ? maxIso(asOf, addDays(bk.start, -14)) : null;
    const stepCost =
      (closure === "lane-offpeak" || closure === "lane-staged") && adtOk && ctx.roadUserCost
        ? ctx.roadUserCost({ adt: b.adt!, detourKm: detour ?? 0, closure, truckPct: b.truckPct })
        : null;
    const stepCostText = stepCost != null ? ` Delay from this closure costs road users about ${money(stepCost)} a weekday (shared traffic model).` : "";
    return add({
      id: `traffic-${pkg}`,
      stage: "traffic",
      title: `Arrange ${CLOSURE_TEXT[closure]} for the ${what}`,
      owner: TRAFFIC,
      due: byDate ? due(byDate, `By ${formatDay(byDate)}`, { assumed: true }) : due(null, "Before construction starts"),
      status: trafficData
        ? { kind: "waiting", on: trafficData, text: "Waits on confirmed ADT and detour." }
        : { kind: "waiting", on: after, text: "Waits on the work list." },
      why: `${CLOSURE_WHY[closure]}${stepCostText} ${rucText}${hol}`,
      sources: [
        nbiSrc("ADT_029, DETOUR_KILOS_019"),
        SRC.roadUserCost,
        SRC.closureHours,
        SRC.holidays,
        ...(closure === "full" ? [SRC.rehabReplace] : []),
        ...(LIVE_CLOSURE[closure]
          ? [
              {
                label: "3D work-zone view",
                kind: "data" as const,
                ref: `live view, ${LIVE_CLOSURE[closure]} closure, weekday`,
                href: `/live/${encodeURIComponent(b.id)}?closure=${LIVE_CLOSURE[closure]}&day=weekday`,
              },
            ]
          : []),
      ],
      tags: ["Assumed"],
    });
  };
  // Traffic steps sit in stage 4 but are created after resourcing; keep stage order on output.
  if (scopeInhouse && inhouseBooking) trafficPlan("inhouse", openInhouse, inhouseBooking, scopeInhouse);
  if (scopeContract && contractBooking) trafficPlan("contract", contractItems, contractBooking, scopeContract);
  if (scopeCapital) trafficPlan("capital", [], null, scopeCapital);

  // ---------------------------------------------------------------- 6. Procurement
  let procContract: string | null = null;
  let procBid: string | null = null;
  let ntp: string | null = null;
  if (resContract && contractBooking) {
    const items = [...new Set(contractItems.flatMap((i) => i.payItems))];
    const contracts = new Set(items.flatMap((i) => (PAY_ITEMS[i]?.contracts ?? "").split(", ")));
    const tabs = BID_TABS.filter((t) => contracts.has(t.contract));
    const by = maxIso(asOf, addDays(contractBooking.start, -14));
    procContract = add({
      id: "proc-contract",
      stage: "procurement",
      title: `Issue a task order to ${contractBooking.crew.crew} at bid-tab unit prices`,
      owner: DBE,
      due: due(by, `By ${formatDay(by)}`, { assumed: true }),
      status: { kind: "waiting", on: scopeContract ?? resContract, text: "Waits on the contract work list." },
      why: items.length
        ? `Price the task order from the median low bids on MassDOT's 2026 bridge contracts: ${items.map((i) => `${i} ${PAY_ITEMS[i].desc} $${PAY_ITEMS[i].price.toLocaleString("en-US")}/${PAY_ITEMS[i].unit}`).join("; ")}.`
        : "None of these items has a pay item in a unit that converts, so the task order needs the contractor's quote checked against the 2026 bid tabulations.",
      sources: [
        DATA.unitCosts(items.length ? items.join(", ") : "(none matched)"),
        ...(tabs.length ? tabs : BID_TABS).map((t) => ({ label: t.label, kind: "report" as const, ref: `data/bridges/docs/${t.file}`, href: reportUrl(t.file) })),
      ],
      items: items.map((i) => ({ label: `${i} ${PAY_ITEMS[i].desc}`, qty: `per ${PAY_ITEMS[i].unit}`, cost: PAY_ITEMS[i].price, note: `Contracts ${PAY_ITEMS[i].contracts}` })),
    });
  }
  if (scopeCapital) {
    const tpl = nbi.ownerCode === "01" ? TEMPLATE.state : TEMPLATE.municipal;
    const tplSrc = nbi.ownerCode === "01" ? SRC.templateState : SRC.templateMunicipal;
    const prc = addDays(asOf, 60);
    const advertise = addDays(prc, tpl.prcToAdvertise);
    const bid = addDays(advertise, tpl.advertiseToBid);
    ntp = addDays(bid, tpl.bidToNtp);
    const prcId = add({
      id: "proc-prc",
      stage: "procurement",
      title: "Submit the project for PRC approval",
      owner: DBE,
      due: due(prc, `By ${formatDay(prc)}`, { assumed: true }),
      status: { kind: "waiting", on: scopeCapital, text: "Waits on the capital candidate decision." },
      why: "Project Review Committee approval is the first milestone in MassDOT's typical bridge schedule; design cannot start before it.",
      sources: [tplSrc],
    });
    const design = add({
      id: "proc-design",
      stage: "procurement",
      title: "Take design, permits and right-of-way through to advertising",
      owner: DBE,
      due: due(advertise, `Advertise about ${monthYear(advertise)}`),
      status: { kind: "waiting", on: prcId, text: "Waits on PRC approval." },
      why: `The ${nbi.ownerCode === "01" ? "state" : "municipal"} right-of-way template runs ${Math.round(tpl.prcToAdvertise / 30.4)} months from PRC approval to advertising (survey, design submissions, environmental permits, right-of-way).`,
      sources: [tplSrc],
    });
    procBid = add({
      id: "proc-bid",
      stage: "procurement",
      title: "Advertise, open bids and issue the construction NTP",
      owner: DBE,
      due: due(ntp, `Bids ${formatDay(bid)}, NTP ${formatDay(ntp)}`),
      status: { kind: "waiting", on: design, text: "Waits on design and permits." },
      why: `The template allows ${tpl.advertiseToBid} days from advertising to bid opening and ${tpl.bidToNtp} days from bid opening to notice to proceed; check bids against the 2026 bid tabulations.`,
      sources: [
        tplSrc,
        DATA.unitCosts("all 553 items"),
        ...BID_TABS.map((t) => ({ label: t.label, kind: "report" as const, ref: `data/bridges/docs/${t.file}`, href: reportUrl(t.file) })),
      ],
    });
  }

  // ---------------------------------------------------------------- 7. Execute and close out
  const execIds: string[] = [];
  const liveWos = workOrders.filter((w) => w.status !== "Closed");
  for (const w of liveWos) {
    const crew = ctx.crews.find((c) => c.crew === w.crew);
    const winter = parseSeasonRange(crew?.winterRestriction ?? "") ?? parseSeasonRange("Dec 1 - Mar 31")!;
    const until = /deferred/i.test(w.status) ? endOfBlackout(asOf, winter) : null;
    const deferred = until != null;
    execIds.push(
      add({
        id: `exec-wo-${w.id}`,
        stage: "execute",
        title: `Finish ${w.id}: ${w.workType.charAt(0).toLowerCase()}${w.workType.slice(1)}`,
        owner: crew
          ? crewOwner(crew)
          : { role: w.crew.includes("CONTRACTOR") ? "Contractor" : "Crew", label: `Crew ${w.crew}`, crewId: w.crew, simulated: true },
        due: deferred ? due(until, `From ${formatDay(until)}`) : due(w.opened, `${w.status} since ${formatDay(w.opened)}`),
        status: deferred
          ? blocked("winter", "Deferred for winter (Simulated work order).", until ?? undefined)
          : ready,
        why: `This ${w.category.toLowerCase()} work order is ${w.status.toLowerCase()} for ${w.crew}${w.estHours != null ? ` with ${w.estHours} hours estimated` : ""}.`,
        sources: [DATA.workOrders(w.id)],
        tags: crew?.assumed ? ["Simulated", "Assumed"] : ["Simulated"],
        work: [woWork(w)].filter((x): x is CrewWork => x != null),
      }),
    );
  }

  if (resInhouse && inhouseBooking) {
    const bk = inhouseBooking;
    const skills = new Set(openInhouse.map((i) => i.skill));
    const linked = liveWos.filter((w) => {
      const s = woSkill(w);
      return s != null && skills.has(s);
    });
    execIds.push(
      add({
        id: "exec-inhouse",
        stage: "execute",
        title: linked.length
          ? `Carry out the in-house work under ${linked.map((w) => w.id).join(", ")}`
          : "Open a work order and carry out the in-house work",
        owner: crewOwner(bk.crew),
        due: due(bk.start, formatRange(bk.start, bk.end), { end: bk.end }),
        status:
          bk.code && bk.start > asOf
            ? blocked(bk.code, bk.reason ?? `Window opens ${formatDay(bk.start)}.`, bk.start)
            : { kind: "waiting", on: resInhouse, text: "Waits on the crew booking." },
        why: linked.length
          ? `Work orders already open for this bridge cover part of the list; add the rest to them rather than opening duplicates.`
          : "Open one work order per bridge visit so hours and materials post against the bridge.",
        sources: [DATA.crews(bk.crew.crew), DATA.workOrders(linked.length ? linked.map((w) => w.id).join(", ") : "none open for this work")],
        tags: bk.crew.assumed ? ["Simulated", "Assumed"] : ["Simulated"],
        work: openInhouse.filter((i) => i.cycleDue !== false).map(crewWork),
      }),
    );
  }
  if (resContract && contractBooking) {
    const bk = contractBooking;
    execIds.push(
      add({
        id: "exec-contract",
        stage: "execute",
        title: "Carry out the contract work",
        owner: crewOwner(bk.crew),
        due: due(bk.start, formatRange(bk.start, bk.end), { end: bk.end }),
        status:
          bk.code && bk.start > asOf
            ? blocked(bk.code, bk.reason ?? `Window opens ${formatDay(bk.start)}.`, bk.start)
            : { kind: "waiting", on: procContract ?? resContract, text: "Waits on the task order." },
        why: `${bk.crew.crew} works under the task order; ${bk.crew.winterRestriction ? `${bk.crew.winterRestriction.toLowerCase()}.` : "no season limit listed."}`,
        sources: [DATA.crews(bk.crew.crew)],
        tags: bk.crew.assumed || districtNote ? ["Simulated", "Assumed"] : ["Simulated"],
        work: contractItems.filter((i) => !i.done && i.cycleDue !== false).map(crewWork),
      }),
    );
  }
  if (procBid && ntp) {
    execIds.push(
      add({
        id: "exec-capital",
        stage: "execute",
        title: "Build the rehabilitation or replacement",
        owner: { role: "Contractor", label: "Contractor (low bidder)" },
        due: due(ntp, `From ${formatDay(ntp)}`),
        status: { kind: "waiting", on: procBid, text: "Waits on the construction NTP." },
        why: "Construction starts at notice to proceed; keep the interim safety checks above in force until the new or rehabilitated bridge opens.",
        sources: [nbi.ownerCode === "01" ? SRC.templateState : SRC.templateMunicipal],
      }),
    );
  }

  const workExec = execIds.filter((id) => id === "exec-inhouse" || id === "exec-contract" || id === "exec-capital");
  if (workExec.length) {
    const last = workExec[workExec.length - 1];
    const closeUpdate = add({
      id: "close-elements",
      stage: "execute",
      title: scopeCapital
        ? "Do an initial inspection when the rebuilt bridge opens"
        : "Update element condition states and the SI&A after the work",
      owner: INSPECTION,
      due: due(null, "After the work"),
      status: { kind: "waiting", on: last, text: "Waits on the work." },
      why: scopeCapital
        ? "A rehabilitated or new structure gets an initial inspection that records its as-built condition and quantities."
        : "Element-level data has to be revised to document repairs, so the next ranking sees the bridge as it now is.",
      sources: [scopeCapital ? SRC.initialInspection : SRC.elementUpdate],
    });
    if (scourNow) {
      add({
        id: "close-scour",
        stage: "execute",
        title: "Send the post-repair inspection for Item 113 re-evaluation",
        owner: INSPECTION,
        due: due(null, "After the countermeasures"),
        status: { kind: "waiting", on: closeUpdate, text: "Waits on the post-repair inspection." },
        why: "Once scour countermeasures are in, the DBIE forwards the inspection to the ABIE so Item 113 can be recoded.",
        sources: [SRC.scourReeval, nbiSrc("SCOUR_CRITICAL_113")],
      });
    }
    add({
      id: "close-next-insp",
      stage: "execute",
      title: "Set the next inspection date and interval (Items 90 to 92)",
      owner: INSPECTION,
      due: due(null, "After the update"),
      status: { kind: "waiting", on: closeUpdate, text: "Waits on the condition update." },
      why: "The interval is coded to the bridge's condition after the work, and ratings of 4 or lower go to the DBIE so Items 90 to 92 are recoded in time.",
      sources: [SRC.item91, SRC.sdReporting],
    });
  }

  // ---------------------------------------------------------------- finish
  const order = new Map<Stage, number>([
    ["safety", 0],
    ["inspection", 1],
    ["scope", 2],
    ["traffic", 3],
    ["resourcing", 4],
    ["procurement", 5],
    ["execute", 6],
  ]);
  const sorted = steps
    .map((s, i) => ({ s, i }))
    .sort((a, b2) => order.get(a.s.stage)! - order.get(b2.s.stage)! || a.i - b2.i)
    .map(({ s }) => s);

  // Simulated/Assumed tags from sources, then hook citations.
  for (const s of sorted) {
    const tags = new Set<StepTag>(s.tags ?? []);
    if (s.sources.some((x) => x.kind === "simulated") || s.owner.simulated) tags.add("Simulated");
    if (s.sources.some((x) => x.assumed) || s.owner.assumed || s.due.assumed) tags.add("Assumed");
    s.tags = tags.size ? [...tags] : undefined;
    if (ctx.citations) {
      const topic = TOPIC_BY_PREFIX.find(([p]) => s.id.startsWith(p))?.[1];
      if (topic) {
        for (const c of ctx.citations(topic, b.id))
          s.sources.push({ label: c.label, kind: c.simulated ? "simulated" : "report", ref: c.href, href: c.href });
      }
    }
  }

  const firstReady = sorted.find((s) => s.status.kind === "ready");
  const firstBlocked = sorted.find((s) => s.status.kind === "blocked");
  const urgency: Urgency = b.postingStatus === "K" || (se != null && se <= 2) || scourNow ? "I" : flags.length || band === "rehab" ? "A" : "P";

  return {
    bridgeId: b.id,
    bridge: {
      bdept: b.bdept,
      bin: b.bin,
      town: b.town,
      cluster: b.cluster,
      facilityCarried: b.facilityCarried,
      featureCrossed: b.featureCrossed,
      condition: b.condition,
      lowestRating: b.lowestRating,
      probability: b.model?.probability ?? null,
      district: nbi.district,
    },
    band,
    urgency,
    flags,
    asOf,
    steps: sorted,
    nextStepId: (firstReady ?? firstBlocked)?.id ?? null,
    blockerCount: sorted.filter((s) => s.status.kind === "blocked").length,
    roadUserCostPerDay,
  };
}

/** Band label for display, e.g. "Rehab / replace". */
export function bandLabel(band: Workflow["band"]): string {
  return ACTION_BANDS[band].short;
}
