// Web Worker: re-runs the dispatch engine off the main thread with the user's parameters.
// Returns the compact view plus every job's decision trace (kept in memory by the page).
import { jobDetail, toView, type DispatchView, type JobDetail } from "@/lib/workflows/view";
import { runSim } from "./engine";
import type { SimInput, SimParams } from "./types";

export type WorkerRequest = { id: number; input?: SimInput; params: SimParams };
export type WorkerResponse = { id: number; view?: DispatchView; details?: Record<string, JobDetail>; error?: string };

let cached: SimInput | null = null;

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, input, params } = e.data;
  try {
    if (input) cached = input;
    if (!cached) throw new Error("No input sent to the worker yet");
    const result = runSim(cached, params);
    const details = Object.fromEntries(result.jobs.map((j) => [j.id, jobDetail(j)]));
    (self as unknown as Worker).postMessage({ id, view: toView(cached, result), details } satisfies WorkerResponse);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) } satisfies WorkerResponse);
  }
};
