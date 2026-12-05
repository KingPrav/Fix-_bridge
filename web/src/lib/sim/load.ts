// Server-only loader for the quarter-plan simulation. Reads bridges.sqlite (read-only)
// through lib/db.ts and the cached bridge list in lib/data.ts, and returns a plain
// SimInput the browser worker can run. Cached for the life of the server.
import { cacheLife } from "next/cache";
import { all } from "@/lib/db";
import { getBridges } from "@/lib/data";
import { getWorkflows } from "@/lib/workflows/data";
import type {
  BridgeIn,
  CrewIn,
  DistrictCode,
  Interval,
  JobIn,
  Skill,
  StormIn,
  SimInput,
} from "./types";

const str = (v: unknown) => (v == null ? "" : String(v).trim());
const num = (v: unknown) => {
  const s = str(v);
  if (s === "" || s.toUpperCase() === "N") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const IN_HOUSE_SKILLS: Skill[] = ["drains", "joints", "deck", "railing", "bearings", "signs", "upkeep", "inspect"];
const ALL_SKILLS: Skill[] = [...IN_HOUSE_SKILLS, "structural", "specialty"];

// ---------------------------------------------------------------- crews

const DIST: Record<string, DistrictCode> = { "District 6 (Greater Boston)": "06", "District 1 (Western MA)": "01" };

/** Normal-normal shrinkage of group means toward the pooled mean (Efron & Morris). */
function shrinkMeans(groups: { key: string; values: number[] }[]): Map<string, Interval> {
  const allVals = groups.flatMap((g) => g.values);
  const mu = allVals.reduce((s, v) => s + v, 0) / Math.max(1, allVals.length);
  const sigma2 = allVals.reduce((s, v) => s + (v - mu) ** 2, 0) / Math.max(1, allVals.length - 1) || 1e-6;
  const means = groups.filter((g) => g.values.length).map((g) => g.values.reduce((s, v) => s + v, 0) / g.values.length);
  const between = means.reduce((s, m) => s + (m - mu) ** 2, 0) / Math.max(1, means.length - 1);
  const avgN = groups.reduce((s, g) => s + g.values.length, 0) / Math.max(1, groups.length);
  // Method of moments, floored so the prior never collapses to a point.
  const tau2 = Math.max(between - sigma2 / Math.max(1, avgN), sigma2 * 0.002);
  const out = new Map<string, Interval>();
  for (const g of groups) {
    const n = g.values.length;
    const raw = n ? g.values.reduce((s, v) => s + v, 0) / n : null;
    const prec = n / sigma2 + 1 / tau2;
    const est = raw == null ? mu : (n * raw) / sigma2 / prec + mu / tau2 / prec;
    const se = Math.sqrt(1 / prec);
    out.set(g.key, { raw, est, lo: est - 1.96 * se, hi: est + 1.96 * se });
  }
  return out;
}

/** Beta-binomial shrinkage of a rate toward the pooled rate (prior strength k, Assumed). */
function shrinkRates(groups: { key: string; hits: number; n: number }[], k = 30): Map<string, Interval> {
  const H = groups.reduce((s, g) => s + g.hits, 0);
  const N = groups.reduce((s, g) => s + g.n, 0);
  const p0 = N ? H / N : 0.5;
  const out = new Map<string, Interval>();
  for (const g of groups) {
    const a = g.hits + k * p0;
    const bb = g.n - g.hits + k * (1 - p0);
    const est = a / (a + bb);
    const se = Math.sqrt((est * (1 - est)) / (a + bb + 1));
    out.set(g.key, { raw: g.n ? g.hits / g.n : null, est, lo: Math.max(0, est - 1.96 * se), hi: Math.min(1, est + 1.96 * se) });
  }
  return out;
}

const ON_TIME_DAYS: Record<string, number> = { Emergency: 2, Repair: 30, Preventive: 30, Routine: 30 }; // Assumed targets

function loadCrews(bridges: BridgeIn[]): CrewIn[] {
  const rows = all(`SELECT * FROM simulated_crews_calendar ORDER BY CREW`);
  const byCrew = new Map<string, Record<string, unknown>>();
  for (const r of rows) byCrew.set(str(r.CREW), r);
  // D1-BRG3 has work orders but no calendar row: copy D1-BRG2 (Assumed).
  const d1b2 = byCrew.get("D1-BRG2");
  if (d1b2 && !byCrew.has("D1-BRG3")) byCrew.set("D1-BRG3", { ...d1b2, CREW: "D1-BRG3", __assumed: true });

  // Performance from closed work orders (Simulated).
  const wo = all(
    `SELECT CREW, CATEGORY, EST_HOURS, ACTUAL_HOURS, julianday(DATE_CLOSED) - julianday(DATE_OPENED) AS days
     FROM simulated_work_orders WHERE STATUS = 'Closed'`,
  );
  const speed = new Map<string, number[]>();
  const onTime = new Map<string, { hits: number; n: number }>();
  const emerg = new Map<string, number[]>();
  for (const r of wo) {
    const c = str(r.CREW);
    const est = num(r.EST_HOURS);
    const act = num(r.ACTUAL_HOURS);
    const days = num(r.days);
    const cat = str(r.CATEGORY);
    if (est && act != null) (speed.get(c) ?? speed.set(c, []).get(c)!).push(act / est);
    if (days != null) {
      const o = onTime.get(c) ?? { hits: 0, n: 0 };
      o.n++;
      if (days <= (ON_TIME_DAYS[cat] ?? 30)) o.hits++;
      onTime.set(c, o);
      if (cat === "Emergency") (emerg.get(c) ?? emerg.set(c, []).get(c)!).push(days);
    }
  }
  const ids = [...byCrew.keys()].sort();
  const sp = shrinkMeans(ids.map((k) => ({ key: k, values: speed.get(k) ?? [] })));
  const ot = shrinkRates(ids.map((k) => ({ key: k, ...(onTime.get(k) ?? { hits: 0, n: 0 }) })));
  const em = shrinkMeans(ids.map((k) => ({ key: k, values: emerg.get(k) ?? [] })));

  // Composite rank: faster, more on time, quicker to emergencies. Ties and emergency order only.
  const z = (m: Map<string, Interval>, k: string, sign: number) => {
    const vals = ids.map((i) => m.get(i)!.est);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length) || 1;
    return (sign * (m.get(k)!.est - mean)) / sd;
  };
  const composite = new Map(ids.map((k) => [k, z(sp, k, -1) + z(ot, k, 1) + z(em, k, -1)]));
  const ranked = [...ids].sort((a, c) => composite.get(c)! - composite.get(a)!);

  const yard = (d: DistrictCode) => {
    const pts = bridges.filter((x) => x.district === d);
    const n = Math.max(1, pts.length);
    return { lat: pts.reduce((s, p) => s + p.lat, 0) / n, lon: pts.reduce((s, p) => s + p.lon, 0) / n };
  };

  return ids.map((id) => {
    const r = byCrew.get(id)!;
    const contractor = id.includes("CONTRACTOR");
    const district = DIST[str(r.DISTRICT)] ?? (id.startsWith("D1") ? "01" : "06");
    const winterRule = str(r.WINTER_RESTRICTION);
    return {
      id,
      district,
      districtLabel: str(r.DISTRICT),
      size: num(r.CREW_SIZE) ?? 3,
      hoursPerWeek: num(r.HOURS_PER_WEEK_AVAILABLE) ?? 60,
      canDo: str(r.CAN_DO),
      cannotDo: str(r.CANNOT_DO),
      winterRule,
      winterRestricted: /no deck concrete or joint work/i.test(winterRule),
      contractor,
      skills: contractor ? ALL_SKILLS : IN_HOUSE_SKILLS,
      bookedThrough: str(r.BOOKED_THROUGH),
      yard: yard(district),
      assumed: r.__assumed
        ? "No calendar row for D1-BRG3 (it has 127 work orders). Copied from D1-BRG2."
        : null,
      perf: {
        orders: (speed.get(id) ?? []).length,
        speed: sp.get(id)!,
        onTime: ot.get(id)!,
        emergencyDays: em.get(id)!,
        rank: ranked.indexOf(id) + 1,
      },
    } satisfies CrewIn;
  });
}

// ---------------------------------------------------------------- bridges

/** Route a bridge carries, for the corridor rule (Assumed): "I  93 SB" -> "I93", "HWY   SUMMER ST" -> "SUMMER ST". */
export function corridorOf(facility: string): string {
  const f = facility.toUpperCase().replace(/\s+/g, " ").trim();
  const m = f.match(/^(I|US|ST|SR|RT)\s*(\d+)/);
  if (m) return `${m[1]}${m[2]}`;
  return f.replace(/^HWY\s+/, "").replace(/\s+(NB|SB|EB|WB)$/, "");
}

async function loadBridges(): Promise<BridgeIn[]> {
  const ranked = await getBridges();
  const extra = new Map(
    all(
      `SELECT STRUCTURE_NUMBER_008 AS id, HIGHWAY_DISTRICT_002 AS d, COUNTY_CODE_003 AS c, DETOUR_KILOS_019 AS det,
              TRAFFIC_LANES_ON_028A AS lanes, SERVICE_UND_042B AS su,
              FUNCTIONAL_CLASS_026 AS fc, TRAFFIC_DIRECTION_102 AS dir FROM derived_bridges`,
    ).map((r) => [str(r.id), r]),
  );
  const out: BridgeIn[] = ranked.map((x) => {
    const e = extra.get(x.id) ?? {};
    const d = str(e.d).padStart(2, "0") as DistrictCode;
    const det = num(e.det);
    const flags: string[] = [];
    let detourKm: number | null = det;
    if (det == null || det === 0 || det === 199) {
      detourKm = null;
      flags.push(`Detour ${det ?? "blank"} km treated as unknown; district median used`);
    }
    const adt = x.adt && x.adt > 0 ? x.adt : null;
    if (!adt) flags.push("ADT 0 or missing: left out of road-user cost");
    const su = num(e.su);
    return {
      id: x.id,
      bdept: x.bdept,
      name: x.facilityCarried,
      town: x.town,
      district: (["01", "04", "06"].includes(d) ? d : "06") as DistrictCode,
      cluster: x.cluster,
      county: num(e.c),
      lat: x.lat,
      lon: x.lon,
      adt,
      detourKm,
      lanes: Math.max(1, num(e.lanes) ?? 2),
      probability: x.model?.probability ?? null,
      lowestRating: x.lowestRating,
      deck: x.deck,
      // Item 42B: 5-9 are waterway services; a channel rating also means water below.
      overWater: (su != null && su >= 5) || x.channel != null,
      scourCode: x.scourCode,
      nextInspectionDue: x.nextInspectionDue,
      flags,
      corridor: `${d}|${corridorOf(x.facilityCarried)}`,
      truckPct: x.truckPct ?? null,
      functionalClass: str(e.fc) || null,
      trafficDirection: num(e.dir),
    };
  });
  // District median detour for unknowns (km).
  for (const d of ["01", "04", "06"] as DistrictCode[]) {
    const vals = out.filter((x) => x.district === d && x.detourKm != null).map((x) => x.detourKm!).sort((a, c) => a - c);
    const med = vals.length ? vals[Math.floor(vals.length / 2)] : 3;
    for (const x of out) if (x.district === d && x.detourKm == null) x.detourKm = med;
  }
  return out;
}

// ---------------------------------------------------------------- jobs

/**
 * Jobs come from the workflow steps: every step with crew work (work orders,
 * in-house and contract packages, inspection access) becomes one job per work
 * item. Steps owned by people stay desk actions and never reach the crews.
 */
export const TREATMENT_BRIDGES = 40;
export const TREATMENTS_PER_BRIDGE = 3;

async function buildJobs(bridges: BridgeIn[]) {
  const ids = new Set(bridges.map((x) => x.id));
  const workflows = await getWorkflows();
  // Element treatments reach the crews for the highest-probability bridges only, a few per
  // bridge (Assumed quarter scope); the rest stay on the bridge's own workflow.
  const treatmentBridges = new Set(
    [...bridges]
      .filter((x) => x.probability != null)
      .sort((a, c) => (c.probability ?? 0) - (a.probability ?? 0))
      .slice(0, TREATMENT_BRIDGES)
      .map((x) => x.id),
  );
  const jobs: JobIn[] = [];
  const counts = { workOrders: 0, treatments: 0, preservation: 0, inspections: 0 };
  for (const w of workflows) {
    if (!ids.has(w.bridgeId)) continue;
    let treatments = 0;
    for (const step of w.steps) {
      for (const k of step.work ?? []) {
        if (k.source === "treatment" && (!treatmentBridges.has(w.bridgeId) || ++treatments > TREATMENTS_PER_BRIDGE)) continue;
        if (k.source === "work-order") counts.workOrders++;
        else if (k.source === "treatment") counts.treatments++;
        else if (k.source === "preservation") counts.preservation++;
        else counts.inspections++;
        jobs.push({
          id: k.source === "work-order" ? k.key.slice(3) : `${w.bridgeId}:${k.key}`,
          bridgeId: w.bridgeId,
          stepId: step.id,
          stepTitle: step.title,
          workType: k.label,
          skill: k.skill,
          estHours: k.estHours,
          gate: k.gate,
          winterWork: k.winterWork,
          closure: k.closure,
          cost: k.cost,
          costBasis: k.costBasis,
          stream: k.stream,
          source: k.source,
          effect: k.effect,
          earliestMonth: k.earliestMonth,
          due: k.due,
          preferredCrew: k.preferredCrew,
          note: k.note,
          simulated: k.simulated,
          assumed: k.assumed,
        });
      }
    }
  }
  return { jobs, counts };
}

// ---------------------------------------------------------------- weather

const WEATHER_TYPES = [
  "Flood", "Flash Flood", "Coastal Flood", "Heavy Rain",
  "Heavy Snow", "Winter Storm", "Blizzard", "Ice Storm", "Winter Weather",
  "Extreme Cold/Wind Chill", "Cold/Wind Chill", "Frost/Freeze",
  "High Wind", "Strong Wind", "Thunderstorm Wind", "Tropical Storm",
];

const COUNTY_FIPS: Record<string, number> = {
  BARNSTABLE: 1, BERKSHIRE: 3, BRISTOL: 5, DUKES: 7, ESSEX: 9, FRANKLIN: 11, HAMPDEN: 13,
  HAMPSHIRE: 15, MIDDLESEX: 17, NANTUCKET: 19, NORFOLK: 21, PLYMOUTH: 23, SUFFOLK: 25, WORCESTER: 27,
};

function loadStorms(bridges: BridgeIn[]): { storms: StormIn[]; years: number[] } {
  const countyDistricts = new Map<number, Set<DistrictCode>>();
  for (const x of bridges) {
    if (x.county == null) continue;
    const d: DistrictCode = x.district === "01" ? "01" : "06"; // District 4 shares Greater Boston weather
    (countyDistricts.get(x.county) ?? countyDistricts.set(x.county, new Set()).get(x.county)!).add(d);
  }
  const ph = WEATHER_TYPES.map(() => "?").join(",");
  const rows = all(
    `SELECT EVENT_ID, BEGIN_YEARMONTH, BEGIN_DAY, END_YEARMONTH, END_DAY, EVENT_TYPE, CZ_TYPE, CZ_FIPS, CZ_NAME,
            BEGIN_LAT, BEGIN_LON, DAMAGE_PROPERTY
     FROM public_storm_events WHERE trim(EVENT_TYPE) IN (${ph})`,
    ...WEATHER_TYPES,
  );
  const seen = new Set<string>();
  const storms: StormIn[] = [];
  for (const r of rows) {
    const id = str(r.EVENT_ID);
    const ym = str(r.BEGIN_YEARMONTH);
    if (seen.has(id) || !/^\d{6}$/.test(ym)) continue;
    seen.add(id);
    const zone = str(r.CZ_NAME);
    let fips: number | null = null;
    if (str(r.CZ_TYPE).toUpperCase() === "C") fips = num(r.CZ_FIPS);
    else for (const [name, f] of Object.entries(COUNTY_FIPS)) if (zone.toUpperCase().includes(name)) fips = f;
    const districts = fips != null ? [...(countyDistricts.get(fips) ?? [])] : [];
    if (!districts.length) continue;
    const eym = str(r.END_YEARMONTH);
    storms.push({
      id,
      year: Number(ym.slice(0, 4)),
      month: Number(ym.slice(4)),
      day: num(r.BEGIN_DAY) ?? 1,
      endMonth: /^\d{6}$/.test(eym) ? Number(eym.slice(4)) : Number(ym.slice(4)),
      endDay: num(r.END_DAY) ?? num(r.BEGIN_DAY) ?? 1,
      type: str(r.EVENT_TYPE),
      zone,
      districts: districts.sort(),
      lat: num(r.BEGIN_LAT),
      lon: num(r.BEGIN_LON),
      damage: str(r.DAMAGE_PROPERTY),
    });
  }
  storms.sort((a, c) => a.year - c.year || a.month - c.month || a.day - c.day);
  const years = [...new Set(storms.map((s) => s.year))].sort();
  return { storms, years };
}

// ---------------------------------------------------------------- entry point

export async function getSimInput(): Promise<SimInput> {
  "use cache";
  cacheLife("max");
  const bridges = await loadBridges();
  const crews = loadCrews(bridges);
  const { jobs, counts } = await buildJobs(bridges);
  const { storms, years } = loadStorms(bridges);
  return { crews, bridges, jobs, storms, stormYears: years, generated: counts };
}
