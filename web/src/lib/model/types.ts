// Contract for the decision-tree model artifact (web/src/generated/model.json).
// Produced offline by scripts/train-model.ts; read by lib/model/index.ts and the UI.

export interface Metrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  confusion: { tp: number; fp: number; tn: number; fn: number };
}

export interface TreeNode {
  id: number;
  samples: number;
  positives: number; // training samples with label 1 at this node
  probability: number; // class-balanced probability of Priority Review at this node
  impurity: number; // gini
  // split nodes
  feature?: string;
  featureLabel?: string;
  kind?: "numeric" | "categorical";
  threshold?: number; // numeric: value <= threshold goes left
  categories?: string[]; // categorical: value in categories goes left
  missingGoesLeft?: boolean;
  left?: number;
  right?: number;
  // leaf
  leaf?: boolean;
}

export interface PathStep {
  nodeId: number;
  feature: string;
  label: string; // human feature name
  value: string | number | null; // the bridge's value (null = missing)
  test: string; // e.g. "≤ 1957.5" or "in {Steel, Steel continuous}"
  passed: boolean; // true = went left (test true)
}

export interface BridgePrediction {
  probability: number; // 0..1 from the tree leaf
  predicted: 0 | 1; // probability >= 0.5
  actual: 0 | 1; // the priority-review rule applied to the real ratings
  leafId: number;
  path: PathStep[];
  forestProbability?: number;
}

export interface FeatureSpec {
  name: string;
  label: string;
  kind: "numeric" | "categorical";
  source: string; // NBI item(s) it comes from
  description: string;
}

export interface ModelArtifact {
  version: string;
  trainedAt: string; // ISO
  source: string; // training file, row counts
  label: {
    name: string; // "Priority Review"
    rules: string[]; // plain sentences, any-of
    adtThreshold: number; // top-quartile ADT cut used by the rule
  };
  features: FeatureSpec[];
  excluded: { name: string; reason: string }[]; // leakage audit
  split: {
    trainingPool: number; // MA bridges outside the 200 focus bridges
    train: number;
    test: number;
    focusBridges: number; // scored, never trained on
    positiveRate: number; // in training pool
    seed: number;
  };
  tree: {
    params: Record<string, string | number>;
    nodes: TreeNode[]; // nodes[0] is the root
    rules: string[]; // readable if/then lines, one per leaf
    metrics: Metrics; // on the held-out test set
    importance: { feature: string; label: string; importance: number }[];
  };
  forest?: {
    params: Record<string, string | number>;
    metrics: Metrics;
    importance: { feature: string; label: string; importance: number }[];
  };
  focusMetrics: { tree: Metrics; forest?: Metrics }; // on the 200 focus bridges (unseen)
  predictions: Record<string, BridgePrediction>; // keyed by STRUCTURE_NUMBER_008, all 200
  limitations: string[];
}
