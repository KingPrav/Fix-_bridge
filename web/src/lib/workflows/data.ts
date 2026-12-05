// Cached, server-only reads for the workflow pages. Every function is
// "use cache" + cacheLife("max"): the dataset is static, and the as-of date is
// captured once per cache entry so the queue and detail pages agree.
import { cacheLife } from "next/cache";
import { all } from "@/lib/db";
import { getBridgeDetail, getBridges } from "@/lib/data";
import type { Cluster } from "@/lib/types";
import { buildWorkflow } from "./build";
import { citationHook } from "./citations";
import { roadUserCostPerDay } from "@/lib/traffic/cost";
import type { ClosureType } from "@/lib/traffic/types";
import type { BridgeNbi, ClosureKind, CrewRecord, Workflow, WorkflowContext } from "./types";

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}
function num(v: unknown): number | null {
  const s = str(v);
  if (!s || s.toUpperCase() === "N") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Crew calendar (Simulated). D1-BRG3 runs work orders but is missing from the calendar: added with D1-BRG2's profile (Assumed). */
function readCrews(): CrewRecord[] {
  const crews: CrewRecord[] = all(`SELECT * FROM simulated_crews_calendar ORDER BY CREW`).map((r) => {
    const districtLabel = str(r.DISTRICT);
    const crew = str(r.CREW);
    return {
      crew,
      district: districtLabel.match(/District\s+(\d+)/i)?.[1] ?? "",
      districtLabel,
      size: num(r.CREW_SIZE),
      hoursPerWeek: num(r.HOURS_PER_WEEK_AVAILABLE),
      canDo: str(r.CAN_DO),
      cannotDo: str(r.CANNOT_DO),
      winterRestriction: str(r.WINTER_RESTRICTION),
      bookedThrough: str(r.BOOKED_THROUGH) || null,
      contractor: /CONTRACTOR/i.test(crew),
    };
  });
  const known = new Set(crews.map((c) => c.crew));
  const woCrews = all(`SELECT DISTINCT trim(CREW) AS crew FROM simulated_work_orders`).map((r) => str(r.crew));
  for (const name of woCrews) {
    if (!name || known.has(name)) continue;
    const district = name.match(/^D(\d+)-/)?.[1];
    const twin = crews.find((c) => c.district === district && !c.contractor && c.crew === `D${district}-BRG2`) ??
      crews.find((c) => c.district === district && !c.contractor);
    if (!twin) continue;
    crews.push({
      ...twin,
      crew: name,
      assumed: `${name} is not in the crew calendar; its hours, skills and booking are assumed to match ${twin.crew}.`,
    });
  }
  return crews;
}

/** Extra NBI items the shared road-user cost model refines with (Items 28A, 26, 102). */
interface TrafficNbi {
  lanes: number | null;
  functionalClass: string | null;
  trafficDirection: number | null;
}
const traffic = new Map<string, TrafficNbi>();

function readNbi(): Map<string, BridgeNbi> {
  const rows = all(
    `SELECT STRUCTURE_NUMBER_008, HIGHWAY_DISTRICT_002, OWNER_022, DETOUR_KILOS_019, HIGHWAY_SYSTEM_104,
            MAX_SPAN_LEN_MT_048, COUNTY_CODE_003, TRAFFIC_LANES_ON_028A, FUNCTIONAL_CLASS_026,
            TRAFFIC_DIRECTION_102
       FROM derived_bridges`,
  );
  const out = new Map<string, BridgeNbi>();
  for (const r of rows) {
    const d = str(r.HIGHWAY_DISTRICT_002);
    const owner = str(r.OWNER_022);
    out.set(str(r.STRUCTURE_NUMBER_008), {
      district: d ? String(Number(d)) : null,
      ownerCode: owner ? owner.padStart(2, "0") : null,
      detourKm: num(r.DETOUR_KILOS_019),
      nhs: str(r.HIGHWAY_SYSTEM_104) === "1",
      maxSpanM: num(r.MAX_SPAN_LEN_MT_048),
      countyCode: num(r.COUNTY_CODE_003),
    });
    traffic.set(str(r.STRUCTURE_NUMBER_008), {
      lanes: num(r.TRAFFIC_LANES_ON_028A),
      functionalClass: str(r.FUNCTIONAL_CLASS_026) || null,
      trafficDirection: num(r.TRAFFIC_DIRECTION_102),
    });
  }
  return out;
}

function todayIso(): string {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

const LIVE_CLOSURE: Record<ClosureKind, ClosureType> = {
  under: "shoulder",
  "lane-offpeak": "one-lane",
  "lane-staged": "half-width",
  full: "full",
};

/**
 * Hook into the shared road-user cost model (src/lib/traffic/cost.ts), so every
 * page shows the same dollar figure. Citations come from getBridgeDetail().citations.
 */
function hooks(id: string): Pick<WorkflowContext, "roadUserCost"> {
  const t = traffic.get(id);
  return {
    roadUserCost: ({ adt, detourKm, closure, truckPct }) =>
      roadUserCostPerDay({
        adt,
        detourKm,
        closure: LIVE_CLOSURE[closure],
        truckPct,
        lanes: t?.lanes,
        functionalClass: t?.functionalClass,
        trafficDirection: t?.trafficDirection,
        dayType: "weekday",
      }).usd,
  };
}

const EMPTY_NBI: BridgeNbi = { district: null, ownerCode: null, detourKm: null, nhs: false, maxSpanM: null, countyCode: null };

async function build(id: string, asOf: string, crews: CrewRecord[], nbi: Map<string, BridgeNbi>): Promise<Workflow | null> {
  const detail = await getBridgeDetail(id);
  if (!detail) return null;
  return buildWorkflow(detail, {
    asOf,
    crews,
    nbi: nbi.get(id) ?? EMPTY_NBI,
    citations: citationHook(detail.citations),
    ...hooks(id),
  });
}

/** Every bridge's workflow, in decision-tree order (the order of getBridges). */
export async function getWorkflows(cluster?: Cluster): Promise<Workflow[]> {
  "use cache";
  cacheLife("max");
  const asOf = todayIso();
  const crews = readCrews();
  const nbi = readNbi();
  const bridges = await getBridges(cluster);
  const out: Workflow[] = [];
  for (const b of bridges) {
    const w = await build(b.id, asOf, crews, nbi);
    if (w) out.push(w);
  }
  return out;
}

export async function getWorkflow(id: string): Promise<Workflow | null> {
  "use cache";
  cacheLife("max");
  return build(id.trim(), todayIso(), readCrews(), readNbi());
}

export async function getCrews(): Promise<CrewRecord[]> {
  "use cache";
  cacheLife("max");
  return readCrews();
}
