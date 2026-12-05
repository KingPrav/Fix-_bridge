// Cached, server-only entry points for pages. The dataset is static, so every
// read is cached for the life of the server ("use cache" + cacheLife("max")).
import { cacheLife } from "next/cache";
import * as b from "./bridges";
import { getModel, getPrediction } from "./model";
import { citationsFor } from "./doc-index";
import { TOPIC_KEYS } from "./doc-topics";
import { reportsFor } from "./reports";
import type { BridgeSummary, Cluster } from "./types";

export const CLUSTERS: Cluster[] = ["Greater Boston", "Western MA"];

export function parseCluster(value: string | string[] | undefined): Cluster | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return CLUSTERS.find((c) => c === v);
}

export async function getBridges(cluster?: Cluster) {
  "use cache";
  cacheLife("max");
  return rankByModel(b.listBridges(cluster ? { cluster } : undefined));
}

function withModel(bridge: BridgeSummary): BridgeSummary {
  const p = getPrediction(bridge.id);
  if (!p) return bridge;
  return { ...bridge, model: { probability: p.probability, predicted: p.predicted, actual: p.actual } };
}

/** The decision tree is the main ranking: probability desc, then evidence points. */
function rankByModel(list: BridgeSummary[]): BridgeSummary[] {
  return list
    .map(withModel)
    .sort(
      (x, y) => (y.model?.probability ?? -1) - (x.model?.probability ?? -1) || y.score - x.score,
    );
}

export async function getModelArtifact() {
  "use cache";
  cacheLife("max");
  return getModel();
}

export async function getKpis(cluster?: Cluster) {
  "use cache";
  cacheLife("max");
  return b.kpis(cluster ? { cluster } : undefined);
}

export async function getBridgeDetail(id: string) {
  "use cache";
  cacheLife("max");
  const bridge = b.getBridge(id);
  if (!bridge) return null;
  const prediction = getPrediction(bridge.id);
  const leaf = prediction ? (getModel().tree.nodes.find((n) => n.id === prediction.leafId) ?? null) : null;
  return {
    bridge: withModel(bridge),
    prediction,
    leaf,
    history: b.ratingHistory(id),
    elements: b.elements(id),
    workOrders: b.workOrders(id),
    storms: b.stormsSinceLastInspection(id),
    reports: reportsFor(id),
    // Best passage in this bridge's reports per topic, for "Source: ..., p. N" links.
    citations: citationsFor(bridge, TOPIC_KEYS),
  };
}

export async function getAllBridgeIds() {
  "use cache";
  cacheLife("max");
  return b.listBridges().map((x) => x.id);
}
