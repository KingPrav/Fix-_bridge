// CART decision tree + random forest, pure TypeScript (no dependencies).
// Mirrors scikit-learn's DecisionTreeClassifier / RandomForestClassifier logic for
// binary labels: gini impurity, midpoint thresholds on numeric features, sample
// weights (class_weight), min_samples_leaf, max_depth, sqrt max_features per split.
// Additions over sklearn: native categorical splits ("value in {…}", categories
// sorted by positive rate) and missing values routed to the larger child.
// Runs under Node type stripping, so: explicit .ts imports, type-only imports.
import type { Metrics, PathStep, TreeNode } from "./types.ts";

export type Value = number | string | null;
export type FeatureKind = "numeric" | "categorical";

export interface FeatureDef {
  name: string;
  label: string;
  kind: FeatureKind;
}

export interface TreeOptions {
  maxDepth: number;
  minSamplesLeaf: number;
  /** Features examined per split; undefined = all (plain CART). */
  maxFeatures?: number;
  /** Required when maxFeatures is set. */
  rng?: () => number;
}

/** Training-time extras kept outside the public TreeNode contract. */
export interface NodeExtra {
  /** Training samples at this node with a missing value for the split feature. */
  missing: number;
  /** Categorical split: categories present at the node that went right. */
  rightCategories?: string[];
}

export interface FittedTree {
  nodes: TreeNode[];
  extras: NodeExtra[];
  /** Normalised impurity-decrease importance, indexed like the feature list. */
  importance: number[];
}

// ---------- seeded PRNG ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** sklearn class_weight="balanced": n_samples / (n_classes * count(class)). */
export function balancedWeights(y: readonly number[]): number[] {
  const n = y.length;
  const pos = y.reduce((s, v) => s + v, 0);
  const neg = n - pos;
  const wPos = pos > 0 ? n / (2 * pos) : 0;
  const wNeg = neg > 0 ? n / (2 * neg) : 0;
  return y.map((v) => (v === 1 ? wPos : wNeg));
}

// ---------- tree ----------

const gini = (wPos: number, wTot: number): number => {
  if (wTot <= 0) return 0;
  const p = wPos / wTot;
  return 2 * p * (1 - p);
};

interface Split {
  feature: number;
  improvement: number; // weighted impurity decrease (unnormalised)
  threshold?: number;
  leftCats?: string[];
  rightCats?: string[];
  missingGoesLeft: boolean;
  left: number[];
  right: number[];
  missing: number;
}

export function fitTree(
  X: readonly Value[][],
  y: readonly number[],
  w: readonly number[],
  features: readonly FeatureDef[],
  opts: TreeOptions,
): FittedTree {
  const nodes: TreeNode[] = [];
  const extras: NodeExtra[] = [];
  const imp = new Array<number>(features.length).fill(0);
  const minLeaf = opts.minSamplesLeaf;

  const stats = (idx: number[]) => {
    let pos = 0;
    let wPos = 0;
    let wTot = 0;
    for (const i of idx) {
      wTot += w[i];
      if (y[i] === 1) {
        pos++;
        wPos += w[i];
      }
    }
    return { pos, wPos, wTot };
  };

  const childGain = (
    wPosL: number,
    wTotL: number,
    wPosR: number,
    wTotR: number,
  ) => wTotL * gini(wPosL, wTotL) + wTotR * gini(wPosR, wTotR);

  // Best split on one feature, or null. Returns also whether the feature is constant.
  const splitOn = (
    f: number,
    idx: number[],
    parentCost: number,
  ): { split: Split | null; constant: boolean } => {
    const present: number[] = [];
    const missing: number[] = [];
    let wPosM = 0;
    let wTotM = 0;
    for (const i of idx) {
      if (X[i][f] === null) {
        missing.push(i);
        wTotM += w[i];
        if (y[i] === 1) wPosM += w[i];
      } else present.push(i);
    }
    let totPos = 0;
    let totW = 0;
    for (const i of present) {
      totW += w[i];
      if (y[i] === 1) totPos += w[i];
    }
    let best: Split | null = null;
    // Evaluate a boundary: nL present samples go left.
    const consider = (
      nL: number,
      wPosL: number,
      wTotL: number,
      make: () => Omit<Split, "improvement" | "missingGoesLeft" | "left" | "right" | "missing" | "feature">,
      leftIdx: () => number[],
    ) => {
      const nR = present.length - nL;
      const missLeft = nL >= nR;
      const cL = nL + (missLeft ? missing.length : 0);
      const cR = nR + (missLeft ? 0 : missing.length);
      if (cL < minLeaf || cR < minLeaf) return;
      let pL = wPosL;
      let tL = wTotL;
      let pR = totPos - wPosL;
      let tR = totW - wTotL;
      if (missLeft) {
        pL += wPosM;
        tL += wTotM;
      } else {
        pR += wPosM;
        tR += wTotM;
      }
      const improvement = parentCost - childGain(pL, tL, pR, tR);
      if (improvement <= 1e-12) return;
      if (best && improvement <= best.improvement) return;
      const l = leftIdx();
      const lset = new Set(l);
      const r = present.filter((i) => !lset.has(i));
      best = {
        feature: f,
        improvement,
        missingGoesLeft: missLeft,
        left: missLeft ? l.concat(missing) : l,
        right: missLeft ? r : r.concat(missing),
        missing: missing.length,
        ...make(),
      };
    };

    if (features[f].kind === "numeric") {
      const sorted = present.slice().sort((a, b) => (X[a][f] as number) - (X[b][f] as number));
      const first = sorted.length ? (X[sorted[0]][f] as number) : 0;
      const last = sorted.length ? (X[sorted[sorted.length - 1]][f] as number) : 0;
      if (sorted.length < 2 || first === last) return { split: null, constant: true };
      let wPosL = 0;
      let wTotL = 0;
      for (let k = 0; k < sorted.length - 1; k++) {
        const i = sorted[k];
        wTotL += w[i];
        if (y[i] === 1) wPosL += w[i];
        const a = X[i][f] as number;
        const b = X[sorted[k + 1]][f] as number;
        if (a === b) continue;
        let t = (a + b) / 2;
        if (t === b) t = a;
        const nL = k + 1;
        consider(nL, wPosL, wTotL, () => ({ threshold: t }), () => sorted.slice(0, nL));
      }
    } else {
      const groups = new Map<string, { idx: number[]; wPos: number; wTot: number }>();
      for (const i of present) {
        const c = X[i][f] as string;
        let g = groups.get(c);
        if (!g) groups.set(c, (g = { idx: [], wPos: 0, wTot: 0 }));
        g.idx.push(i);
        g.wTot += w[i];
        if (y[i] === 1) g.wPos += w[i];
      }
      if (groups.size < 2) return { split: null, constant: true };
      const cats = [...groups.entries()].sort((a, b) => {
        const ra = a[1].wPos / a[1].wTot;
        const rb = b[1].wPos / b[1].wTot;
        return ra - rb || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
      });
      let wPosL = 0;
      let wTotL = 0;
      let nL = 0;
      for (let k = 0; k < cats.length - 1; k++) {
        const g = cats[k][1];
        wPosL += g.wPos;
        wTotL += g.wTot;
        nL += g.idx.length;
        const cut = k + 1;
        consider(
          nL,
          wPosL,
          wTotL,
          () => ({
            leftCats: cats.slice(0, cut).map((c) => c[0]).sort(),
            rightCats: cats.slice(cut).map((c) => c[0]).sort(),
          }),
          () => cats.slice(0, cut).flatMap((c) => c[1].idx),
        );
      }
    }
    return { split: best, constant: false };
  };

  const build = (idx: number[], depth: number): number => {
    const s = stats(idx);
    const impurity = gini(s.wPos, s.wTot);
    const id = nodes.length;
    const node: TreeNode = {
      id,
      samples: idx.length,
      positives: s.pos,
      probability: s.wTot > 0 ? s.wPos / s.wTot : 0,
      impurity,
    };
    nodes.push(node);
    extras.push({ missing: 0 });

    let best: Split | null = null;
    if (depth < opts.maxDepth && idx.length >= 2 * minLeaf && impurity > 0) {
      const parentCost = s.wTot * impurity;
      const order =
        opts.maxFeatures !== undefined && opts.rng
          ? shuffle(features.map((_, i) => i), opts.rng)
          : features.map((_, i) => i);
      const limit = opts.maxFeatures ?? features.length;
      let visited = 0;
      for (const f of order) {
        if (visited >= limit) break;
        const { split, constant } = splitOn(f, idx, parentCost);
        if (!constant) visited++;
        if (split && (!best || (split as Split).improvement > best.improvement)) best = split;
      }
    }

    if (!best) {
      node.leaf = true;
      return id;
    }
    const sp: Split = best;
    imp[sp.feature] += sp.improvement;
    const f = features[sp.feature];
    node.feature = f.name;
    node.featureLabel = f.label;
    node.kind = f.kind;
    if (f.kind === "numeric") node.threshold = sp.threshold;
    else node.categories = sp.leftCats;
    node.missingGoesLeft = sp.missingGoesLeft;
    extras[id] = { missing: sp.missing, rightCategories: sp.rightCats };
    node.left = build(sp.left, depth + 1);
    node.right = build(sp.right, depth + 1);
    return id;
  };

  build(
    X.map((_, i) => i),
    0,
  );
  const total = imp.reduce((a, b) => a + b, 0);
  return { nodes, extras, importance: imp.map((v) => (total > 0 ? v / total : 0)) };
}

/** True when the row goes to the left child of a split node. */
export function goesLeft(node: TreeNode, v: Value): boolean {
  if (v === null || v === undefined) return node.missingGoesLeft ?? true;
  if (node.kind === "numeric") return (v as number) <= (node.threshold as number);
  return (node.categories ?? []).includes(String(v));
}

export function predictLeaf(
  nodes: readonly TreeNode[],
  features: readonly FeatureDef[],
  row: readonly Value[],
): { leaf: TreeNode; path: PathStep[] } {
  const index = new Map(features.map((f, i) => [f.name, i]));
  const path: PathStep[] = [];
  let node = nodes[0];
  while (!node.leaf) {
    const v = row[index.get(node.feature as string) as number];
    const left = goesLeft(node, v);
    path.push({
      nodeId: node.id,
      feature: node.feature as string,
      label: node.featureLabel as string,
      value: v,
      test: splitTest(node),
      passed: left,
    });
    node = nodes[(left ? node.left : node.right) as number];
  }
  return { leaf: node, path };
}

export function fmtNum(v: number): string {
  const a = Math.abs(v);
  const digits = a >= 100 ? 1 : a >= 1 ? 2 : 3;
  return String(Number(v.toFixed(digits)));
}

/** The left-branch test, e.g. "≤ 62.5" or "in {Steel, Wood or timber}". */
export function splitTest(node: TreeNode): string {
  if (node.kind === "numeric") return `≤ ${fmtNum(node.threshold as number)}`;
  return `in {${(node.categories ?? []).join(", ")}}`;
}

// ---------- forest ----------

export interface ForestOptions extends TreeOptions {
  nEstimators: number;
  seed: number;
}

export interface FittedForest {
  trees: TreeNode[][];
  importance: number[];
}

/** Bootstrap + balanced_subsample class weights + random feature subsets per split. */
export function fitForest(
  X: readonly Value[][],
  y: readonly number[],
  features: readonly FeatureDef[],
  opts: ForestOptions,
): FittedForest {
  const rng = mulberry32(opts.seed);
  const trees: TreeNode[][] = [];
  const imp = new Array<number>(features.length).fill(0);
  const n = X.length;
  for (let t = 0; t < opts.nEstimators; t++) {
    const boot: number[] = [];
    for (let k = 0; k < n; k++) boot.push(Math.floor(rng() * n));
    const bx = boot.map((i) => X[i]);
    const by = boot.map((i) => y[i]);
    const tree = fitTree(bx, by, balancedWeights(by), features, {
      maxDepth: opts.maxDepth,
      minSamplesLeaf: opts.minSamplesLeaf,
      maxFeatures: opts.maxFeatures,
      rng,
    });
    trees.push(tree.nodes);
    tree.importance.forEach((v, i) => (imp[i] += v));
  }
  const total = imp.reduce((a, b) => a + b, 0);
  return { trees, importance: imp.map((v) => (total > 0 ? v / total : 0)) };
}

export function predictForest(
  forest: FittedForest,
  features: readonly FeatureDef[],
  row: readonly Value[],
): number {
  let s = 0;
  for (const nodes of forest.trees) s += predictLeaf(nodes, features, row).leaf.probability;
  return s / forest.trees.length;
}

// ---------- metrics ----------

export function computeMetrics(actual: readonly number[], predicted: readonly number[]): Metrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  actual.forEach((a, i) => {
    const p = predicted[i];
    if (a === 1 && p === 1) tp++;
    else if (a === 0 && p === 1) fp++;
    else if (a === 0 && p === 0) tn++;
    else fn++;
  });
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    accuracy: r4(actual.length ? (tp + tn) / actual.length : 0),
    precision: r4(precision),
    recall: r4(recall),
    f1: r4(f1),
    confusion: { tp, fp, tn, fn },
  };
}
