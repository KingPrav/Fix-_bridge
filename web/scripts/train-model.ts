// Trains BridgeWatch's interpretable "Priority Review" model on Massachusetts NBI 2025
// and writes src/generated/model.json (contract: src/lib/model/types.ts).
// Run from web/: npm run train   (Node >= 23 type stripping; no Python).
// Deterministic: seeded PRNG, fixed hyperparameters, trainedAt = newest input mtime.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  balancedWeights,
  computeMetrics,
  fitForest,
  fitTree,
  fmtNum,
  mulberry32,
  predictForest,
  predictLeaf,
  shuffle,
  type FeatureDef,
  type Value,
} from "../src/lib/model/cart.ts";
import type {
  BridgePrediction,
  FeatureSpec,
  ModelArtifact,
  TreeNode,
} from "../src/lib/model/types.ts";

const WEB = path.resolve(import.meta.dirname, "..");
const ROOT = path.resolve(WEB, "..");
const NBI_FILE = path.join(ROOT, "data/bridges/stretch/PUBLIC_nbi_massachusetts_full_2025.txt");
const DB_FILE = path.join(ROOT, "data/bridges/bridges.sqlite");
const OUT_FILE = path.join(WEB, "src/generated/model.json");

const SEED = 21;
const DATA_YEAR = 2025;
const TREE_PARAMS = { criterion: "gini", max_depth: 5, min_samples_leaf: 40, class_weight: "balanced" };
const FOREST_PARAMS = {
  n_estimators: 140,
  max_depth: 10,
  min_samples_leaf: 12,
  max_features: "sqrt",
  bootstrap: "true",
  class_weight: "balanced_subsample",
};

type Raw = Record<string, string | null | undefined>;

// ---------- parsing ----------

/** Comma-delimited, single-quoted text fields (quotes may contain commas; '' = literal '). */
function parseLine(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = line.length;
  while (i <= n) {
    if (line[i] === "'") {
      let s = "";
      i++;
      while (i < n) {
        if (line[i] === "'") {
          if (line[i + 1] === "'") {
            s += "'";
            i += 2;
            continue;
          }
          if (i + 1 === n || line[i + 1] === ",") {
            i++;
            break;
          }
        }
        s += line[i++];
      }
      out.push(s);
      i++; // skip comma
    } else {
      let j = line.indexOf(",", i);
      if (j < 0) j = n;
      out.push(line.slice(i, j));
      i = j + 1;
    }
  }
  return out;
}

function readNbi(file: string): Raw[] {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.length > 0);
  const header = parseLine(lines[0]);
  return lines.slice(1).map((line, k) => {
    const v = parseLine(line);
    if (v.length !== header.length) {
      throw new Error(`Row ${k + 2}: ${v.length} fields, expected ${header.length}`);
    }
    return Object.fromEntries(header.map((h, i) => [h, v[i]]));
  });
}

const str = (r: Raw, k: string): string => String(r[k] ?? "").trim();

/** Number or null; "N", blank and non-numeric codes are missing. */
function num(r: Raw, k: string): number | null {
  const s = str(r, k);
  if (s === "" || s.toUpperCase() === "N") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

// ---------- NBI code labels (FHWA Recording and Coding Guide, 1995) ----------

const DESIGN_LOAD: Record<string, string> = {
  "0": "Other or unknown",
  "1": "H 10",
  "2": "H 15",
  "3": "HS 15",
  "4": "H 20",
  "5": "HS 20",
  "6": "HS 20 + Mod",
  "7": "Pedestrian",
  "8": "Railroad",
  "9": "HS 25",
  A: "HL 93",
  B: "Greater than HL 93",
  C: "Other",
};
const SERVICE_ON: Record<string, string> = {
  "0": "Other",
  "1": "Highway",
  "2": "Railroad",
  "3": "Pedestrian/bicycle",
  "4": "Highway and railroad",
  "5": "Highway and pedestrian",
  "6": "Interchange overpass",
  "7": "Third-level interchange",
  "8": "Fourth-level interchange",
  "9": "Building or plaza",
};
const SERVICE_UNDER: Record<string, string> = {
  "0": "Other",
  "1": "Highway",
  "2": "Railroad",
  "3": "Pedestrian/bicycle",
  "4": "Highway and railroad",
  "5": "Waterway",
  "6": "Highway and waterway",
  "7": "Railroad and waterway",
  "8": "Highway, waterway and railroad",
  "9": "Relief for waterway",
};
const MATERIAL: Record<string, string> = {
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
const DESIGN_TYPE: Record<string, string> = {
  "00": "Other",
  "01": "Slab",
  "02": "Stringer/multi-beam or girder",
  "03": "Girder and floorbeam",
  "04": "Tee beam",
  "05": "Box beam, multiple",
  "06": "Box beam, single or spread",
  "07": "Frame",
  "08": "Orthotropic",
  "09": "Deck truss",
  "10": "Through truss",
  "11": "Deck arch",
  "12": "Through arch",
  "13": "Suspension",
  "14": "Stayed girder",
  "15": "Movable lift",
  "16": "Movable bascule",
  "17": "Movable swing",
  "18": "Tunnel",
  "19": "Culvert",
  "20": "Mixed types",
  "21": "Segmental box girder",
  "22": "Channel beam",
};
const SCOUR: Record<string, string> = {
  N: "Not over waterway",
  U: "Unknown foundation",
  T: "Tidal, low risk",
  "0": "Failed (scour)",
  "1": "Scour critical, failure imminent",
  "2": "Scour critical, extensive scour",
  "3": "Scour critical",
  "4": "Stable, action may be needed",
  "5": "Stable within footing",
  "6": "Scour not yet evaluated",
  "7": "Countermeasures installed",
  "8": "Stable above footing",
  "9": "Foundation on dry land",
};
const DISTRICT: Record<string, string> = {
  "01": "District 1 (Lenox)",
  "02": "District 2 (Northampton)",
  "03": "District 3 (Worcester)",
  "04": "District 4 (Arlington)",
  "05": "District 5 (Taunton)",
  "06": "District 6 (Boston)",
};
const OWNER: Record<string, string> = {
  "01": "State highway agency",
  "02": "County highway agency",
  "03": "Town highway agency",
  "04": "City or municipal highway agency",
  "11": "State park or forest agency",
  "12": "Local park or forest agency",
  "21": "Other state agency",
  "25": "Other local agency",
  "26": "Private (not railroad)",
  "27": "Railroad",
  "31": "State toll authority",
  "32": "Local toll authority",
  "60": "Other federal agency",
  "62": "Bureau of Indian Affairs",
  "63": "Fish and Wildlife Service",
  "64": "U.S. Forest Service",
  "66": "National Park Service",
  "68": "Bureau of Land Management",
  "69": "Bureau of Reclamation",
  "70": "Corps of Engineers (civil)",
  "71": "Corps of Engineers (military)",
  "72": "Air Force",
  "73": "Navy/Marines",
  "74": "Army",
  "80": "Unknown",
};

function cat(r: Raw, k: string, labels: Record<string, string>, pad = 0): string | null {
  let code = str(r, k).toUpperCase();
  if (code === "") return null;
  if (pad && /^\d+$/.test(code)) code = code.padStart(pad, "0");
  return labels[code] ?? `Code ${code}`;
}

// ---------- features ----------

interface FeatureImpl extends FeatureSpec {
  get: (r: Raw) => Value;
}

const FEATURES: FeatureImpl[] = [
  {
    name: "BRIDGE_AGE",
    label: "Bridge age (years)",
    kind: "numeric",
    source: "Items 27, 106",
    description: `${DATA_YEAR} minus the year reconstructed (Item 106) if recorded, otherwise the year built (Item 27).`,
    get: (r) => {
      const rec = num(r, "YEAR_RECONSTRUCTED_106");
      const built = num(r, "YEAR_BUILT_027");
      const y = rec !== null && rec > 0 ? rec : built;
      return y !== null && y > 0 ? DATA_YEAR - y : null;
    },
  },
  {
    name: "ADT_029",
    label: "Average daily traffic",
    kind: "numeric",
    source: "Item 29",
    description: "Average daily traffic on the bridge (vehicles per day).",
    get: (r) => num(r, "ADT_029"),
  },
  {
    name: "TRUCK_SHARE",
    label: "Truck share",
    kind: "numeric",
    source: "Item 109",
    description: "Share of daily traffic that is trucks (0 to 1).",
    get: (r) => {
      const v = num(r, "PERCENT_ADT_TRUCK_109");
      return v === null ? null : v / 100;
    },
  },
  {
    name: "TRAFFIC_LANES_ON_028A",
    label: "Lanes on bridge",
    kind: "numeric",
    source: "Item 28A",
    description: "Number of traffic lanes carried by the structure.",
    get: (r) => num(r, "TRAFFIC_LANES_ON_028A"),
  },
  {
    name: "MAIN_UNIT_SPANS_045",
    label: "Main spans",
    kind: "numeric",
    source: "Item 45",
    description: "Number of spans in the main unit.",
    get: (r) => num(r, "MAIN_UNIT_SPANS_045"),
  },
  {
    name: "MAX_SPAN_LEN_MT_048",
    label: "Longest span (m)",
    kind: "numeric",
    source: "Item 48",
    description: "Length of the longest span, metres.",
    get: (r) => num(r, "MAX_SPAN_LEN_MT_048"),
  },
  {
    name: "STRUCTURE_LEN_MT_049",
    label: "Structure length (m)",
    kind: "numeric",
    source: "Item 49",
    description: "Total structure length, metres.",
    get: (r) => num(r, "STRUCTURE_LEN_MT_049"),
  },
  {
    name: "ROADWAY_WIDTH_MT_051",
    label: "Roadway width (m)",
    kind: "numeric",
    source: "Item 51",
    description: "Curb-to-curb roadway width, metres (0 where not applicable, e.g. culverts under fill).",
    get: (r) => num(r, "ROADWAY_WIDTH_MT_051"),
  },
  {
    name: "DECK_WIDTH_MT_052",
    label: "Deck width (m)",
    kind: "numeric",
    source: "Item 52",
    description: "Out-to-out deck width, metres (0 where not applicable).",
    get: (r) => num(r, "DECK_WIDTH_MT_052"),
  },
  {
    name: "DEGREES_SKEW_034",
    label: "Skew (degrees)",
    kind: "numeric",
    source: "Item 34",
    description: "Skew angle in degrees. Code 99 (major variation in skew) is treated as missing.",
    get: (r) => {
      const v = num(r, "DEGREES_SKEW_034");
      return v === 99 ? null : v;
    },
  },
  {
    name: "OPERATING_RATING_064",
    label: "Operating rating (t)",
    kind: "numeric",
    source: "Item 64",
    description: "Maximum permissible live load, metric tons.",
    get: (r) => num(r, "OPERATING_RATING_064"),
  },
  {
    name: "DECK_AREA",
    label: "Deck area (m²)",
    kind: "numeric",
    source: "Items 49 × 52 (FHWA)",
    description: "Deck area in square metres as published by FHWA.",
    get: (r) => num(r, "DECK_AREA"),
  },
  {
    name: "DESIGN_LOAD_031",
    label: "Design load",
    kind: "categorical",
    source: "Item 31",
    description: "Live load the bridge was designed for.",
    get: (r) => cat(r, "DESIGN_LOAD_031", DESIGN_LOAD),
  },
  {
    name: "SERVICE_ON_042A",
    label: "Service on bridge",
    kind: "categorical",
    source: "Item 42A",
    description: "What the bridge carries.",
    get: (r) => cat(r, "SERVICE_ON_042A", SERVICE_ON),
  },
  {
    name: "SERVICE_UND_042B",
    label: "Service under bridge",
    kind: "categorical",
    source: "Item 42B",
    description: "What the bridge crosses.",
    get: (r) => cat(r, "SERVICE_UND_042B", SERVICE_UNDER),
  },
  {
    name: "STRUCTURE_KIND_043A",
    label: "Material",
    kind: "categorical",
    source: "Item 43A",
    description: "Main span material and continuity.",
    get: (r) => cat(r, "STRUCTURE_KIND_043A", MATERIAL),
  },
  {
    name: "STRUCTURE_TYPE_043B",
    label: "Design type",
    kind: "categorical",
    source: "Item 43B",
    description: "Main span design or construction type.",
    get: (r) => cat(r, "STRUCTURE_TYPE_043B", DESIGN_TYPE, 2),
  },
  {
    name: "SCOUR_CRITICAL_113",
    label: "Scour rating",
    kind: "categorical",
    source: "Item 113",
    description: "Scour vulnerability assessment of the foundations.",
    get: (r) => cat(r, "SCOUR_CRITICAL_113", SCOUR),
  },
  {
    name: "HIGHWAY_DISTRICT_002",
    label: "MassDOT district",
    kind: "categorical",
    source: "Item 2",
    description: "MassDOT highway district responsible for the bridge.",
    get: (r) => cat(r, "HIGHWAY_DISTRICT_002", DISTRICT, 2),
  },
  {
    name: "OWNER_022",
    label: "Owner",
    kind: "categorical",
    source: "Item 22",
    description: "Agency that owns the bridge.",
    get: (r) => cat(r, "OWNER_022", OWNER, 2),
  },
];

const EXCLUDED: ModelArtifact["excluded"] = [
  { name: "DECK_COND_058", reason: "Deck condition rating. Feeds LOWEST_RATING and BRIDGE_CONDITION, which define the label." },
  { name: "SUPERSTRUCTURE_COND_059", reason: "Superstructure condition rating. Feeds LOWEST_RATING and BRIDGE_CONDITION, which define the label." },
  { name: "SUBSTRUCTURE_COND_060", reason: "Substructure condition rating. Feeds LOWEST_RATING and BRIDGE_CONDITION, which define the label." },
  { name: "CHANNEL_COND_061", reason: "Channel condition rating, an inspector condition judgement of the same kind as the label inputs." },
  { name: "CULVERT_COND_062", reason: "Culvert condition rating. For culverts it is the LOWEST_RATING, so it re-derives the label." },
  { name: "STRUCTURAL_EVAL_067", reason: "Structural evaluation appraisal. Used directly in the label rule (≤ 4) and computed from the condition ratings." },
  { name: "LOWEST_RATING", reason: "Minimum of items 58 to 62. Used directly in the label rule." },
  { name: "BRIDGE_CONDITION", reason: "FHWA Good/Fair/Poor class from the lowest rating. Poor is a label rule on its own." },
  { name: "WORK_PROPOSED_075A", reason: "Proposed improvement type. Inspectors propose replacement or rehab because of condition, so it encodes the label." },
  { name: "WORK_DONE_BY_075B", reason: "Only filled in when work is proposed, so it carries the same condition signal as Item 75A." },
  { name: "IMP_LEN_MT_076, BRIDGE_IMP_COST_094, ROADWAY_IMP_COST_095, TOTAL_IMP_COST_096, YEAR_OF_IMP_097", reason: "Improvement length, cost and year exist because work was proposed on condition grounds; they encode the label." },
  { name: "INVENTORY_RATING_066, POSTING_EVAL_070, OPEN_CLOSED_POSTED_041", reason: "Load posting and inventory rating are reduced for deteriorated members; kept out to limit leakage (Operating rating is kept as the single load-capacity feature)." },
  { name: "INSPECT_FREQ_MONTHS_091", reason: "Inspection interval. Bridges in poor condition are put on 12-month inspections, so short intervals almost always mean Priority Review (98.6% of bridges at 21 months or less). With it, the tree split on it first and re-learned the label." },
  { name: "SUFFICIENCY_RATING", reason: "Not in this file; if present it would be excluded because it is computed partly from the condition ratings." },
];

// ---------- label ----------

function percentileLinear(values: number[], q: number): number {
  const s = values.slice().sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

function labelOf(r: Raw, adtCut: number): 0 | 1 {
  if (str(r, "BRIDGE_CONDITION").toUpperCase() === "P") return 1;
  const lowest = num(r, "LOWEST_RATING");
  const adt = num(r, "ADT_029");
  if (lowest !== null && lowest <= 5 && adt !== null && adt >= adtCut) return 1;
  const se = num(r, "STRUCTURAL_EVAL_067");
  if (se !== null && se <= 4) return 1;
  return 0;
}

// ---------- readable rules ----------

const fmtValue = (f: FeatureDef | undefined, v: number) =>
  f?.name === "TRUCK_SHARE" ? `${fmtNum(v * 100)}%` : fmtNum(v);

function leafRules(nodes: TreeNode[], extras: { missing: number; rightCategories?: string[] }[], features: FeatureDef[]): string[] {
  const byName = new Map(features.map((f) => [f.name, f]));
  type Bound = { lo?: number; hi?: number; cats?: Set<string>; universe?: Set<string>; orMissing: boolean };
  const list = (items: string[]) =>
    items.length > 1 ? `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}` : items[0];
  const lines: string[] = [];
  const walk = (id: number, bounds: Map<string, Bound>) => {
    const n = nodes[id];
    if (n.leaf) {
      const conds: string[] = [];
      for (const [name, b] of bounds) {
        const f = byName.get(name);
        const label = f?.label ?? name;
        const miss = b.orMissing ? " (or not recorded)" : "";
        if (b.cats) {
          const inSet = [...b.cats].sort();
          const outSet = [...(b.universe ?? [])].filter((c) => !b.cats!.has(c)).sort();
          conds.push(
            outSet.length < inSet.length
              ? `${label} is ${outSet.length === 1 ? "not " + outSet[0] : outSet.length === 2 ? `neither ${outSet[0]} nor ${outSet[1]}` : `none of ${outSet.join(", ")}`}${miss}`
              : `${label} is ${list(inSet)}${miss}`,
          );
        }
        else {
          if (b.lo !== undefined) conds.push(`${label} > ${fmtValue(f, b.lo)}${miss}`);
          if (b.hi !== undefined) conds.push(`${label} ≤ ${fmtValue(f, b.hi)}${miss}`);
        }
      }
      const verdict = n.probability >= 0.5 ? "Priority Review" : "Routine";
      const head = conds.length ? `If ${conds.join(" and ")}` : "All bridges";
      lines.push(`${head} → ${verdict} (p = ${n.probability.toFixed(2)}, ${n.samples} bridges)`);
      return;
    }
    const name = n.feature as string;
    const missingSeen = extras[id].missing > 0;
    for (const side of ["left", "right"] as const) {
      const next = new Map(bounds);
      const prev = bounds.get(name);
      const b: Bound = prev
        ? { lo: prev.lo, hi: prev.hi, cats: prev.cats ? new Set(prev.cats) : undefined, universe: prev.universe, orMissing: prev.orMissing }
        : { orMissing: true };
      const missHere = missingSeen && (side === "left") === !!n.missingGoesLeft;
      b.orMissing = b.orMissing && missHere;
      if (n.kind === "numeric") {
        const t = n.threshold as number;
        if (side === "left") b.hi = b.hi === undefined ? t : Math.min(b.hi, t);
        else b.lo = b.lo === undefined ? t : Math.max(b.lo, t);
      } else {
        const set = new Set(side === "left" ? n.categories : extras[id].rightCategories);
        if (!b.universe) b.universe = new Set([...(n.categories ?? []), ...(extras[id].rightCategories ?? [])]);
        b.cats = b.cats ? new Set([...b.cats].filter((c) => set.has(c))) : set;
      }
      next.set(name, b);
      walk((side === "left" ? n.left : n.right) as number, next);
    }
  };
  walk(0, new Map());
  return lines;
}

// ---------- main ----------

function main() {
  const all = readNbi(NBI_FILE);
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  const focusRows = db
    .prepare("SELECT * FROM derived_bridges ORDER BY STRUCTURE_NUMBER_008")
    .all() as unknown as Raw[];
  db.close();
  const focusIds = new Set(focusRows.map((r) => str(r, "STRUCTURE_NUMBER_008")));

  // Training pool: MA bridges outside the focus set, first occurrence of each structure number.
  const seen = new Set<string>();
  let duplicates = 0;
  const pool: Raw[] = [];
  for (const r of all) {
    const id = str(r, "STRUCTURE_NUMBER_008");
    if (focusIds.has(id)) continue;
    if (seen.has(id)) {
      duplicates++;
      continue;
    }
    seen.add(id);
    pool.push(r);
  }

  const adtValues = pool.map((r) => num(r, "ADT_029")).filter((v): v is number => v !== null);
  const adtCut = percentileLinear(adtValues, 0.75);
  const poolY = pool.map((r) => labelOf(r, adtCut));
  const positives = poolY.filter((v) => v === 1).length;

  // Class-balanced sample (minority class size from each), then stratified 75/25 split.
  const rng = mulberry32(SEED);
  const posIdx = shuffle(poolY.flatMap((v, i) => (v === 1 ? [i] : [])), rng);
  const negIdx = shuffle(poolY.flatMap((v, i) => (v === 0 ? [i] : [])), rng);
  const m = Math.min(posIdx.length, negIdx.length);
  const train: number[] = [];
  const test: number[] = [];
  for (const cls of [posIdx.slice(0, m), negIdx.slice(0, m)]) {
    const nTest = Math.round(cls.length * 0.25);
    test.push(...cls.slice(0, nTest));
    train.push(...cls.slice(nTest));
  }
  train.sort((a, b) => a - b);
  test.sort((a, b) => a - b);

  const features: FeatureDef[] = FEATURES.map(({ name, label, kind }) => ({ name, label, kind }));
  const rowOf = (r: Raw): Value[] => FEATURES.map((f) => f.get(r));
  const poolX = pool.map(rowOf);
  const Xtr = train.map((i) => poolX[i]);
  const ytr = train.map((i) => poolY[i]);
  const Xte = test.map((i) => poolX[i]);
  const yte = test.map((i) => poolY[i]);

  // Decision tree.
  const tree = fitTree(Xtr, ytr, balancedWeights(ytr), features, {
    maxDepth: TREE_PARAMS.max_depth,
    minSamplesLeaf: TREE_PARAMS.min_samples_leaf,
  });
  const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
  for (const n of tree.nodes) {
    n.probability = round(n.probability);
    n.impurity = round(n.impurity);
  }
  const treePred = (row: Value[]) => predictLeaf(tree.nodes, features, row);
  const treeTest = computeMetrics(yte, Xte.map((x) => (treePred(x).leaf.probability >= 0.5 ? 1 : 0)));

  // Random forest benchmark.
  const forest = fitForest(Xtr, ytr, features, {
    nEstimators: FOREST_PARAMS.n_estimators,
    maxDepth: FOREST_PARAMS.max_depth,
    minSamplesLeaf: FOREST_PARAMS.min_samples_leaf,
    maxFeatures: Math.max(1, Math.floor(Math.sqrt(features.length))),
    seed: SEED,
  });
  const forestProb = (row: Value[]) => predictForest(forest, features, row);
  const forestTest = computeMetrics(yte, Xte.map((x) => (forestProb(x) >= 0.5 ? 1 : 0)));

  // Focus bridges: unseen, scored with their own derived_bridges rows.
  const predictions: Record<string, BridgePrediction> = {};
  const fa: number[] = [];
  const ft: number[] = [];
  const ff: number[] = [];
  for (const r of focusRows) {
    const id = String(r.STRUCTURE_NUMBER_008);
    const row = rowOf(r);
    const { leaf, path: steps } = treePred(row);
    const actual = labelOf(r, adtCut);
    const fp = round(forestProb(row));
    predictions[id] = {
      probability: leaf.probability,
      predicted: leaf.probability >= 0.5 ? 1 : 0,
      actual,
      leafId: leaf.id,
      path: steps.map((s) => ({ ...s, value: typeof s.value === "number" ? round(s.value) : s.value })),
      forestProbability: fp,
    };
    fa.push(actual);
    ft.push(leaf.probability >= 0.5 ? 1 : 0);
    ff.push(fp >= 0.5 ? 1 : 0);
  }

  const importance = (imp: number[]) =>
    features
      .map((f, i) => ({ feature: f.name, label: f.label, importance: round(imp[i]) }))
      .sort((a, b) => b.importance - a.importance || a.feature.localeCompare(b.feature));

  const leaves = tree.nodes.filter((n) => n.leaf).length;
  const depthOf = (id: number): number => {
    const n = tree.nodes[id];
    return n.leaf ? 0 : 1 + Math.max(depthOf(n.left as number), depthOf(n.right as number));
  };

  const inputs = [NBI_FILE, DB_FILE, import.meta.filename, path.join(WEB, "src/lib/model/cart.ts")];
  const trainedAt = new Date(Math.max(...inputs.map((f) => Math.floor(fs.statSync(f).mtimeMs / 1000) * 1000))).toISOString();

  const artifact: ModelArtifact = {
    version: `ma-nbi-${DATA_YEAR}-cart-v1`,
    trainedAt,
    source:
      `PUBLIC_nbi_massachusetts_full_${DATA_YEAR}.txt: ${all.length} rows; ${focusIds.size} focus bridges removed, ` +
      `${duplicates} duplicate structure number dropped → ${pool.length}-bridge training pool. ` +
      `Balanced sample of ${2 * m} (${m} per class), ${train.length} train / ${test.length} test.`,
    label: {
      name: "Priority Review",
      rules: [
        "FHWA overall condition is Poor (lowest of the deck, superstructure, substructure or culvert ratings is 4 or below).",
        `The lowest condition rating is 5 or below and average daily traffic is at least ${Math.round(adtCut).toLocaleString("en-US")} vehicles (top quarter of the Massachusetts training pool).`,
        "The structural evaluation appraisal (Item 67) is 4 or below.",
      ],
      adtThreshold: round(adtCut, 2),
    },
    features: FEATURES.map(({ name, label, kind, source, description }) => ({ name, label, kind, source, description })),
    excluded: EXCLUDED,
    split: {
      trainingPool: pool.length,
      train: train.length,
      test: test.length,
      focusBridges: focusRows.length,
      positiveRate: round(positives / pool.length),
      seed: SEED,
    },
    tree: {
      params: { ...TREE_PARAMS, depth: depthOf(0), leaves },
      nodes: tree.nodes,
      rules: leafRules(tree.nodes, tree.extras, features),
      metrics: treeTest,
      importance: importance(tree.importance),
    },
    forest: {
      params: { ...FOREST_PARAMS, max_features_n: Math.max(1, Math.floor(Math.sqrt(features.length))), random_state: SEED },
      metrics: forestTest,
      importance: importance(forest.importance),
    },
    focusMetrics: { tree: computeMetrics(fa, ft), forest: computeMetrics(fa, ff) },
    predictions,
    limitations: [
      "Priority Review is a rule applied to inspection ratings, not an observed failure or repair outcome. The model learns to anticipate that rule from inventory data.",
      "The model was trained on a class-balanced sample, so its probabilities overstate how common Priority Review is. Read them as a ranking, not a calibrated chance.",
      `It uses a single ${DATA_YEAR} NBI snapshot, so it cannot see how fast a bridge is deteriorating.`,
      `The training pool is Massachusetts only (${pool.length} bridges, ${2 * m} after balancing), so some splits rest on few bridges and may not carry over to other states.`,
      "Hyperparameters were fixed in advance (depth 5, at least 40 bridges per leaf) and not tuned; a different setting could rank some bridges differently.",
      "Operating rating is set by engineers partly in response to condition, so it carries some indirect condition signal. Inspection interval was dropped for that reason (see the leakage audit).",
    ],
  };

  // Pretty at the top level; innermost objects (nodes, path steps, metrics) on one line for readable diffs.
  const compact = JSON.stringify(artifact, null, 2).replace(/\{\n[^{}]*?\n\s*\}/g, (m) => m.replace(/\n\s*/g, " "));
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, compact + "\n");

  console.log(`Wrote ${path.relative(WEB, OUT_FILE)}`);
  console.log(`pool ${pool.length}, positives ${positives} (${(100 * positives / pool.length).toFixed(1)}%), ADT cut ${adtCut}, dup ${duplicates}`);
  console.log(`balanced ${2 * m}: train ${train.length}, test ${test.length}`);
  console.log(`tree depth ${depthOf(0)}, leaves ${leaves}`);
  console.log("tree test", treeTest);
  console.log("forest test", forestTest);
  console.log("focus tree", artifact.focusMetrics.tree);
  console.log("focus forest", artifact.focusMetrics.forest);
  console.log("tree importance", artifact.tree.importance.slice(0, 6));
  console.log("forest importance", artifact.forest!.importance.slice(0, 6));
  for (const l of artifact.tree.rules) console.log("  " + l);
}

main();
