// Builds BridgeGeometry (+ the NBI traffic inputs) from derived_bridges.
// Server only: reads bridges.sqlite through the read-only src/lib/db.ts.
import { all, type Row } from "@/lib/db";
import type { BridgeGeometry, BridgeTrafficInputs } from "./types";

// ---------- parsing helpers ----------

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

function num(v: unknown): number | null {
  const s = str(v);
  if (s === "" || s.toUpperCase() === "N") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Positive metres or null (NBI uses 0 for "not applicable"). */
function metres(v: unknown): number | null {
  const n = num(v);
  return n != null && n > 0 ? n : null;
}

/** NBI LAT_016 is DDMMSSss; LONG_017 is DDDMMSSss (west longitude, negated). */
function dms(raw: string, degDigits: number): number {
  const s = raw.padStart(degDigits + 6, "0");
  return Number(s.slice(0, degDigits)) + Number(s.slice(degDigits, degDigits + 2)) / 60 + Number(s.slice(degDigits + 2)) / 100 / 3600;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---------- NBI code labels (FHWA Recording and Coding Guide, 1995) ----------

const KIND_043A: Record<string, string> = {
  "0": "Other",
  "1": "Concrete",
  "2": "Concrete continuous",
  "3": "Steel",
  "4": "Steel continuous",
  "5": "Prestressed concrete",
  "6": "Prestressed concrete continuous",
  "7": "Wood or timber",
  "8": "Masonry",
  "9": "Aluminum, wrought or cast iron",
};

const TYPE_043B: Record<string, string> = {
  "00": "Other",
  "01": "Slab",
  "02": "Stringer/Multi-beam or girder",
  "03": "Girder and floorbeam",
  "04": "Tee beam",
  "05": "Box beam, multiple",
  "06": "Box beam, single or spread",
  "07": "Frame",
  "08": "Orthotropic",
  "09": "Truss, deck",
  "10": "Truss, thru",
  "11": "Arch, deck",
  "12": "Arch, thru",
  "13": "Suspension",
  "14": "Stayed girder",
  "15": "Movable, lift",
  "16": "Movable, bascule",
  "17": "Movable, swing",
  "18": "Tunnel",
  "19": "Culvert",
  "20": "Mixed types",
  "21": "Segmental box girder",
  "22": "Channel beam",
};

export const FUNCTIONAL_CLASS_026: Record<string, string> = {
  "01": "Rural interstate",
  "02": "Rural principal arterial",
  "06": "Rural minor arterial",
  "07": "Rural major collector",
  "08": "Rural minor collector",
  "09": "Rural local",
  "11": "Urban interstate",
  "12": "Urban freeway or expressway",
  "14": "Urban principal arterial",
  "16": "Urban minor arterial",
  "17": "Urban collector",
  "19": "Urban local",
};

// ---------- loading ----------

const COLS = `STRUCTURE_NUMBER_008, FACILITY_CARRIED_007, FEATURES_DESC_006A, LAT_016, LONG_017,
  STRUCTURE_LEN_MT_049, MAX_SPAN_LEN_MT_048, MAIN_UNIT_SPANS_045, APPR_SPANS_046, DECK_WIDTH_MT_052,
  ROADWAY_WIDTH_MT_051, DEGREES_SKEW_034, TRAFFIC_LANES_ON_028A, TRAFFIC_LANES_UND_028B,
  STRUCTURE_KIND_043A, STRUCTURE_TYPE_043B, MIN_VERT_CLR_010, VERT_CLR_UND_054B, ADT_029, YEAR_ADT_030,
  PERCENT_ADT_TRUCK_109, DETOUR_KILOS_019, FUNCTIONAL_CLASS_026, TRAFFIC_DIRECTION_102,
  HIGHWAY_DISTRICT_002, CLUSTER, SERVICE_UND_042B, LOWEST_RATING, BRIDGE_CONDITION`;

interface Fallbacks {
  detourByDistrict: Map<string, number>;
  adtByClass: Map<string, number>;
  adtAll: number;
  detourAll: number;
}

const g = globalThis as unknown as { __trafficFallbacks?: Fallbacks };

function validDetour(v: unknown): number | null {
  const n = num(v);
  return n != null && n > 0 && n !== 199 ? n : null;
}

function validAdt(v: unknown): number | null {
  const n = num(v);
  return n != null && n > 0 ? n : null;
}

function fallbacks(): Fallbacks {
  if (g.__trafficFallbacks) return g.__trafficFallbacks;
  const rows = all(`SELECT HIGHWAY_DISTRICT_002 AS d, FUNCTIONAL_CLASS_026 AS fc, DETOUR_KILOS_019 AS det, ADT_029 AS adt FROM derived_bridges`);
  const byD = new Map<string, number[]>();
  const byC = new Map<string, number[]>();
  const dets: number[] = [];
  const adts: number[] = [];
  for (const r of rows) {
    const d = str(r.d).padStart(2, "0");
    const fc = str(r.fc).padStart(2, "0");
    const det = validDetour(r.det);
    const adt = validAdt(r.adt);
    if (det != null) {
      (byD.get(d) ?? byD.set(d, []).get(d)!).push(det);
      dets.push(det);
    }
    if (adt != null) {
      (byC.get(fc) ?? byC.set(fc, []).get(fc)!).push(adt);
      adts.push(adt);
    }
  }
  const f: Fallbacks = {
    detourByDistrict: new Map([...byD].map(([k, v]) => [k, median(v)!])),
    adtByClass: new Map([...byC].map(([k, v]) => [k, median(v)!])),
    detourAll: median(dets) ?? 3,
    adtAll: median(adts) ?? 1000,
  };
  g.__trafficFallbacks = f;
  return f;
}

function toGeometry(r: Row): BridgeGeometry {
  const fb = fallbacks();
  const district = str(r.HIGHWAY_DISTRICT_002).padStart(2, "0");
  const fc = str(r.FUNCTIONAL_CLASS_026).padStart(2, "0");
  const kind = str(r.STRUCTURE_KIND_043A);
  const type = str(r.STRUCTURE_TYPE_043B).padStart(2, "0");
  const su = num(r.SERVICE_UND_042B);
  // Item 10: 99.99 means no restriction on the bridge; Item 54B is clearance under it.
  const minVert = num(r.MIN_VERT_CLR_010);
  const vertOn = minVert != null && minVert > 0 && minVert < 99 ? minVert : null;
  const cond = str(r.BRIDGE_CONDITION).toUpperCase();
  const traffic: BridgeTrafficInputs = {
    adt: validAdt(r.ADT_029),
    adtYear: num(r.YEAR_ADT_030),
    truckPct: num(r.PERCENT_ADT_TRUCK_109),
    detourKm: validDetour(r.DETOUR_KILOS_019),
    detourKmFallback: fb.detourByDistrict.get(district) ?? fb.detourAll,
    adtFallback: fb.adtByClass.get(fc) ?? fb.adtAll,
    functionalClass: fc,
    functionalClassLabel: FUNCTIONAL_CLASS_026[fc] ?? `Class ${fc}`,
    trafficDirection: num(r.TRAFFIC_DIRECTION_102),
    district,
    cluster: str(r.CLUSTER),
  };
  return {
    id: str(r.STRUCTURE_NUMBER_008),
    name: `${str(r.FACILITY_CARRIED_007).replace(/\s+/g, " ")} over ${str(r.FEATURES_DESC_006A).replace(/\s+/g, " ")}`,
    center: [-dms(str(r.LONG_017), 3), dms(str(r.LAT_016), 2)],
    bearing: null,
    lengthM: metres(r.STRUCTURE_LEN_MT_049),
    maxSpanM: metres(r.MAX_SPAN_LEN_MT_048),
    spans: (num(r.MAIN_UNIT_SPANS_045) ?? 0) + (num(r.APPR_SPANS_046) ?? 0),
    deckWidthM: metres(r.DECK_WIDTH_MT_052),
    roadwayWidthM: metres(r.ROADWAY_WIDTH_MT_051),
    skewDeg: num(r.DEGREES_SKEW_034),
    lanesOn: num(r.TRAFFIC_LANES_ON_028A) ?? 0,
    lanesUnder: num(r.TRAFFIC_LANES_UND_028B) ?? 0,
    vertClearanceM: vertOn ?? metres(r.VERT_CLR_UND_054B),
    structureKind: KIND_043A[kind] ?? "Unknown",
    structureType: TYPE_043B[type] ?? "Unknown",
    // Item 42B service under: 5-9 involve a waterway.
    overWater: su != null && su >= 5,
    lowestRating: num(r.LOWEST_RATING),
    condition: cond === "G" || cond === "F" || cond === "P" ? cond : null,
    traffic,
  };
}

/** Geometry for one bridge by STRUCTURE_NUMBER_008, or null if not found. */
export function getBridgeGeometry(id: string): BridgeGeometry | null {
  const rows = all(`SELECT ${COLS} FROM derived_bridges WHERE STRUCTURE_NUMBER_008 = ?`, id);
  return rows.length ? toGeometry(rows[0]) : null;
}
