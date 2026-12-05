// Loads the trained decision-tree artifact (built offline by scripts/train-model.ts).
// Read at runtime from disk so a retrain only needs a server restart.
import fs from "node:fs";
import path from "node:path";
import type { BridgePrediction, ModelArtifact } from "./types";

export type { BridgePrediction, ModelArtifact } from "./types";

export const MODEL_PATH = path.join(process.cwd(), "src", "generated", "model.json");

let cached: ModelArtifact | null = null;

export function getModel(): ModelArtifact {
  if (!cached) {
    if (!fs.existsSync(MODEL_PATH)) {
      throw new Error(
        `Model artifact missing at ${MODEL_PATH}. Run: npm run train`,
      );
    }
    cached = JSON.parse(fs.readFileSync(MODEL_PATH, "utf8")) as ModelArtifact;
  }
  return cached;
}

export function getPrediction(id: string): BridgePrediction | null {
  return getModel().predictions[id] ?? null;
}
