// Server-side data layer for the 200 bridges. Everything is read once from
// bridges.sqlite (read-only) and cached in module scope.
import { all, type Row } from "./db";
import type {
  BridgeSummary,
  Cluster,
  Condition,
  ElementRow,
  Kpis,
  RatingPoint,
  ScoreReason,
  StormEvent,
  WorkOrder,
} from "./types";

// ---------- parsing helpers ----------

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** Text → number; "", "N" and non-numeric values become null. */
function num(v: unknown): number | null {
  const s = str(v);
  if (s === "" || s.toUpperCase() === "N") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function isoDate(y: number, m: number, d = 1): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** NBI LAT_016 is DDMMSSss; LONG_017 is DDDMMSSss (west longitude, so negated). */
function dms(raw: string, degDigits: number): number {
  const s = raw.padStart(degDigits + 6, "0");
  const deg = Number(s.slice(0, degDigits));
  const min = Number(s.slice(degDigits, degDigits + 2));
  const sec = Number(s.slice(degDigits + 2)) / 100;
  return deg + min / 60 + sec / 3600;
}

/** DATE_OF_INSPECT_090 is MMYY, sometimes 3 chars (leading zero dropped). */
function parseMMYY(raw: unknown): { y: number; m: number } | null {
  const s = str(raw);
  if (!/^\d{3,4}$/.test(s)) return null;
  const p = s.padStart(4, "0");
  const m = Number(p.slice(0, 2));
  const yy = Number(p.slice(2));
  if (m < 1 || m > 12) return null;
  const currentYY = new Date().getFullYear() % 100;
  return { y: yy <= currentYY + 1 ? 2000 + yy : 1900 + yy, m };
}

function addMonths(y: number, m: number, months: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + months;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

const POSTING_LABELS: Record<string, string> = {
  A: "Open",
  B: "Open, pending action",
  D: "Open with temporary shoring",
  E: "Temporary structure",
  K: "Closed",
  P: "Posted for load",
  R: "Posted for other reasons",
};
const POSTED_OR_CLOSED = new Set(["B", "D", "E", "K", "P", "R"]);

const FLOOD_TYPES = ["Flood", "Flash Flood", "Heavy Rain"];

// Massachusetts county FIPS codes (NBI COUNTY_CODE_003 / NOAA CZ_FIPS for CZ_TYPE C).
const MA_COUNTY_FIPS: Record<string, number> = {
  BARNSTABLE: 1,
  BERKSHIRE: 3,
  BRISTOL: 5,
  DUKES: 7,
  ESSEX: 9,
  FRANKLIN: 11,
  HAMPDEN: 13,
  HAMPSHIRE: 15,
  MIDDLESEX: 17,
  NANTUCKET: 19,
  NORFOLK: 21,
  PLYMOUTH: 23,
  SUFFOLK: 25,
  WORCESTER: 27,
};

/**
 * Storm-to-bridge matching.
 * NOAA rows are either county rows (CZ_TYPE "C", CZ_FIPS = county FIPS) or
 * NWS forecast-zone rows (CZ_TYPE "Z", CZ_NAME like "NORTHERN BERKSHIRE",
 * "SOUTHEAST MIDDLESEX", "NORTHWEST MIDDLESEX COUNTY"; case varies).
 * We resolve both to a county FIPS: C rows use CZ_FIPS directly; Z rows take
 * the county whose name appears in CZ_NAME. A bridge matches a storm when its
 * COUNTY_CODE_003 equals that county. Zone rows are matched at county level
 * (a "Northern Berkshire" event counts for every Berkshire bridge), which
 * over-includes slightly but never drops a relevant event. In the current data
 * every Flood / Flash Flood / Heavy Rain row is a C row.
 */
function stormCountyFips(czType: string, czFips: number | null, czName: string): number | null {
  if (czType === "C") return czFips;
  if (czType === "Z") {
    const name = czName.toUpperCase();
    for (const [county, fips] of Object.entries(MA_COUNTY_FIPS)) {
      if (name.includes(county)) return fips;
    }
  }
  return null;
}

// ---------- cached data ----------

interface Internal {
  summary: BridgeSummary;
  countyFips: number | null;
}

interface StormInternal extends StormEvent {
  countyFips: number | null;
}

interface Cache {
  bridges: Internal[];
  byId: Map<string, Internal>;
  history: Map<string, RatingPoint[]>;
  workOrders: Map<string, WorkOrder[]>;
  floodStorms: StormInternal[];
}

let cache: Cache | null = null;

function load(): Cache {
  if (cache) return cache;

  // Rating history: one point per year (first row wins if a year repeats).
  const history = new Map<string, RatingPoint[]>();
  const histRows = all(
    `SELECT CURRENT_STRUCTURE_NUMBER_008 AS id, NBI_YEAR, DECK_COND_058, SUPERSTRUCTURE_COND_059, SUBSTRUCTURE_COND_060
     FROM derived_rating_history ORDER BY CAST(NBI_YEAR AS INTEGER)`,
  );
  for (const r of histRows) {
    const id = str(r.id);
    const year = num(r.NBI_YEAR);
    if (!id || year == null) continue;
    const list = history.get(id) ?? [];
    if (list.length && list[list.length - 1].year === year) continue;
    list.push({
      year,
      deck: num(r.DECK_COND_058),
      superstructure: num(r.SUPERSTRUCTURE_COND_059),
      substructure: num(r.SUBSTRUCTURE_COND_060),
    });
    history.set(id, list);
  }

  // Work orders (SIMULATED), newest first.
  const workOrders = new Map<string, WorkOrder[]>();
  const woRows = all(
    `SELECT * FROM simulated_work_orders ORDER BY DATE_OPENED DESC, WORK_ORDER_ID DESC`,
  );
  for (const r of woRows) {
    const id = str(r.STRUCTURE_NUMBER_008);
    const wo: WorkOrder = {
      id: str(r.WORK_ORDER_ID),
      opened: str(r.DATE_OPENED),
      closed: str(r.DATE_CLOSED) || null,
      workType: str(r.WORK_TYPE),
      category: str(r.CATEGORY),
      crew: str(r.CREW),
      estHours: num(r.EST_HOURS),
      actualHours: num(r.ACTUAL_HOURS),
      status: str(r.STATUS),
    };
    const list = workOrders.get(id) ?? [];
    list.push(wo);
    workOrders.set(id, list);
  }

  // Flood-type storms, newest first.
  const placeholders = FLOOD_TYPES.map(() => "?").join(",");
  const stormRows = all(
    `SELECT EVENT_ID, BEGIN_YEARMONTH, BEGIN_DAY, EVENT_TYPE, CZ_TYPE, CZ_FIPS, CZ_NAME, EVENT_NARRATIVE, EPISODE_NARRATIVE
     FROM public_storm_events WHERE trim(EVENT_TYPE) IN (${placeholders})`,
    ...FLOOD_TYPES,
  );
  const seen = new Set<string>();
  const floodStorms: StormInternal[] = [];
  for (const r of stormRows) {
    const eid = str(r.EVENT_ID);
    if (seen.has(eid)) continue;
    seen.add(eid);
    const ym = str(r.BEGIN_YEARMONTH);
    const day = num(r.BEGIN_DAY) ?? 1;
    if (!/^\d{6}$/.test(ym)) continue;
    const zone = str(r.CZ_NAME);
    floodStorms.push({
      id: eid,
      date: isoDate(Number(ym.slice(0, 4)), Number(ym.slice(4)), day),
      type: str(r.EVENT_TYPE),
      zone,
      narrative: str(r.EVENT_NARRATIVE) || str(r.EPISODE_NARRATIVE),
      countyFips: stormCountyFips(str(r.CZ_TYPE).toUpperCase(), num(r.CZ_FIPS), zone),
    });
  }
  floodStorms.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  // Bridges.
  const rows = all(`SELECT * FROM derived_bridges`);
  const today = new Date();
  const todayIso = isoDate(today.getFullYear(), today.getMonth() + 1, today.getDate());

  // ADT top-quartile threshold across the 200 bridges.
  const adts = rows
    .map((r) => num(r.ADT_029))
    .filter((v): v is number => v != null)
    .sort((a, b) => b - a);
  const adtTopQuartile = adts.length ? adts[Math.max(0, Math.ceil(adts.length / 4) - 1)] : Infinity;

  const bridges: Internal[] = rows.map((r: Row) => {
    const id = str(r.STRUCTURE_NUMBER_008);
    const condition = str(r.BRIDGE_CONDITION) as Condition;
    const deck = num(r.DECK_COND_058);
    const superstructure = num(r.SUPERSTRUCTURE_COND_059);
    const substructure = num(r.SUBSTRUCTURE_COND_060);
    const culvert = num(r.CULVERT_COND_062);
    const lowestRating =
      num(r.LOWEST_RATING) ??
      (() => {
        const v = [deck, superstructure, substructure, culvert].filter((x): x is number => x != null);
        return v.length ? Math.min(...v) : null;
      })();
    const structuralEval = num(r.STRUCTURAL_EVAL_067);
    const scourCode = str(r.SCOUR_CRITICAL_113) || null;
    const scourNum = num(scourCode);
    const scourCritical = scourNum != null && scourNum <= 3;
    const postingStatus = str(r.OPEN_CLOSED_POSTED_041);
    const adt = num(r.ADT_029);

    const insp = parseMMYY(r.DATE_OF_INSPECT_090);
    const inspectFreqMonths = num(r.INSPECT_FREQ_MONTHS_091);
    const lastInspection = insp ? isoDate(insp.y, insp.m) : null;
    let nextInspectionDue: string | null = null;
    if (insp && inspectFreqMonths != null) {
      const due = addMonths(insp.y, insp.m, inspectFreqMonths);
      nextInspectionDue = isoDate(due.y, due.m);
    }
    const inspectionOverdue = nextInspectionDue != null && nextInspectionDue < todayIso;

    const wos = workOrders.get(id) ?? [];
    const openWos = wos.filter((w) => w.status !== "Closed");

    // Rating drop between the two latest history years.
    const hist = history.get(id) ?? [];
    const drops: string[] = [];
    if (hist.length >= 2) {
      const [prev, last] = hist.slice(-2);
      const parts: [string, keyof RatingPoint][] = [
        ["deck", "deck"],
        ["superstructure", "superstructure"],
        ["substructure", "substructure"],
      ];
      for (const [label, k] of parts) {
        const a = prev[k];
        const b = last[k];
        if (a != null && b != null && a - b >= 1) drops.push(`${label} ${a}→${b}`);
      }
    }

    const reasons: ScoreReason[] = [];
    if (condition === "P")
      reasons.push({ points: 40, label: `Rated Poor overall (lowest rating ${lowestRating ?? "n/a"})` });
    if (lowestRating != null && lowestRating <= 5 && adt != null && adt >= adtTopQuartile)
      reasons.push({
        points: 20,
        label: `Lowest rating ${lowestRating} on a busy bridge (${adt.toLocaleString("en-US")} vehicles a day, top quarter of the 200)`,
      });
    if (structuralEval != null && structuralEval <= 4)
      reasons.push({ points: 20, label: `Structural evaluation is ${structuralEval} (4 or lower)` });
    if (scourCritical) reasons.push({ points: 15, label: `Scour critical (code ${scourCode})` });
    if (POSTED_OR_CLOSED.has(postingStatus))
      reasons.push({ points: 10, label: `${POSTING_LABELS[postingStatus]} (status ${postingStatus})` });
    if (drops.length) {
      const [prev, last] = hist.slice(-2);
      reasons.push({
        points: 10,
        label: `Rating dropped between ${prev.year} and ${last.year}: ${drops.join(", ")}`,
      });
    }
    // Overdue is not scored: against the 2025 NBI snapshot nearly every bridge (188/200) is past due,
    // so it does not separate one bridge from another. It is still shown on the bridge.
    const openNonRoutine = openWos.filter((w) => w.category !== "Routine");
    if (openNonRoutine.length)
      reasons.push({
        points: 5,
        label: `${openNonRoutine.length} open non-routine work order${openNonRoutine.length > 1 ? "s" : ""} (Simulated)`,
      });

    const yearRecon = num(r.YEAR_RECONSTRUCTED_106);

    const summary: BridgeSummary = {
      id,
      bdept: `${id.slice(0, 1)}-${id.slice(1, 3)}-${id.slice(3, 6)}`,
      bin: id.slice(6, 9),
      town: str(r.TOWN),
      cluster: str(r.CLUSTER) as Cluster,
      facilityCarried: str(r.FACILITY_CARRIED_007),
      featureCrossed: str(r.FEATURES_DESC_006A),
      yearBuilt: num(r.YEAR_BUILT_027),
      yearReconstructed: yearRecon ? yearRecon : null,
      adt,
      truckPct: num(r.PERCENT_ADT_TRUCK_109),
      condition,
      deck,
      superstructure,
      substructure,
      channel: num(r.CHANNEL_COND_061),
      culvert,
      lowestRating,
      structuralEval,
      scourCode,
      scourCritical,
      postingStatus,
      postingLabel: POSTING_LABELS[postingStatus] ?? postingStatus,
      lastInspection,
      inspectFreqMonths,
      nextInspectionDue,
      inspectionOverdue,
      lat: dms(str(r.LAT_016), 2),
      lon: -dms(str(r.LONG_017), 3),
      deckArea: num(r.DECK_AREA),
      score: reasons.reduce((s, x) => s + x.points, 0),
      reasons,
      openWorkOrders: openWos.length,
    };
    return { summary, countyFips: num(r.COUNTY_CODE_003) };
  });

  bridges.sort((a, b) => b.summary.score - a.summary.score || a.summary.id.localeCompare(b.summary.id));

  cache = {
    bridges,
    byId: new Map(bridges.map((b) => [b.summary.id, b])),
    history,
    workOrders,
    floodStorms,
  };
  return cache;
}

function stormsFor(b: Internal): StormEvent[] {
  const since = b.summary.lastInspection;
  return load()
    .floodStorms.filter(
      (s) => b.countyFips != null && s.countyFips === b.countyFips && (since == null || s.date >= since),
    )
    .map(({ countyFips: _c, ...s }) => s);
}

// ---------- public API ----------

export function listBridges(filter?: { cluster?: Cluster }): BridgeSummary[] {
  const list = load().bridges.map((b) => b.summary);
  return filter?.cluster ? list.filter((b) => b.cluster === filter.cluster) : list;
}

export function getBridge(id: string): BridgeSummary | null {
  return load().byId.get(id.trim())?.summary ?? null;
}

export function ratingHistory(id: string): RatingPoint[] {
  return load().history.get(id.trim()) ?? [];
}

export function elements(id: string): ElementRow[] {
  return all(
    `SELECT * FROM derived_elements WHERE trim(STRUCTURE_NUMBER_008) = ? ORDER BY CAST(ELEMENT_NO AS INTEGER)`,
    id.trim(),
  ).map((r) => ({
    elementNo: num(r.ELEMENT_NO) ?? 0,
    name: str(r.ELEMENT_NAME),
    parentElementNo: num(r.PARENT_ELEMENT_NO),
    totalQty: num(r.TOTAL_QTY) ?? 0,
    cs1: num(r.CS1_GOOD) ?? 0,
    cs2: num(r.CS2_FAIR) ?? 0,
    cs3: num(r.CS3_POOR) ?? 0,
    cs4: num(r.CS4_SEVERE) ?? 0,
  }));
}

/** SIMULATED source: label it in the UI. */
export function workOrders(id: string): WorkOrder[] {
  return load().workOrders.get(id.trim()) ?? [];
}

/** Flood / Flash Flood / Heavy Rain events in the bridge's county since its last inspection, newest first. */
export function stormsSinceLastInspection(id: string): StormEvent[] {
  const b = load().byId.get(id.trim());
  return b ? stormsFor(b) : [];
}

export function kpis(filter?: { cluster?: Cluster }): Kpis {
  const list = load().bridges.filter((b) => !filter?.cluster || b.summary.cluster === filter.cluster);
  let poor = 0,
    postedOrClosed = 0,
    inspectionOverdue = 0,
    scourCriticalWithFlood = 0,
    openWorkOrders = 0;
  for (const b of list) {
    const s = b.summary;
    if (s.condition === "P") poor++;
    if (POSTED_OR_CLOSED.has(s.postingStatus)) postedOrClosed++;
    if (s.inspectionOverdue) inspectionOverdue++;
    if (s.scourCritical && stormsFor(b).length > 0) scourCriticalWithFlood++;
    openWorkOrders += s.openWorkOrders;
  }
  return { total: list.length, poor, postedOrClosed, inspectionOverdue, scourCriticalWithFlood, openWorkOrders };
}
