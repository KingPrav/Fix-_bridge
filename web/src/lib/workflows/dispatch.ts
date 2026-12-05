// Server-only: the default dispatch run (Simulated), computed once and cached for the
// life of the server so /workflows and /workflows/[id] load instantly.
import { cacheLife } from "next/cache";
import { DEFAULT_PARAMS, runSim } from "@/lib/sim/engine";
import { getSimInput } from "@/lib/sim/load";
import type { JobOut, SimResult } from "@/lib/sim/types";
import { jobDetail, toView, type DispatchView, type JobDetail } from "./view";

async function run(): Promise<SimResult> {
  "use cache";
  cacheLife("max");
  return runSim(await getSimInput(), DEFAULT_PARAMS);
}

/** Compact view of the default run for the board. */
export async function getDispatchView(): Promise<DispatchView> {
  "use cache";
  cacheLife("max");
  const [input, r] = await Promise.all([getSimInput(), run()]);
  return toView(input, r);
}

/** Full decision trace of one job in the default run. */
export async function getJobDetail(jobId: string): Promise<JobDetail | null> {
  const j = (await run()).jobs.find((x) => x.id === jobId);
  return j ? jobDetail(j) : null;
}

/** Every job of the default run on one bridge, with its trace. */
export async function getBridgeDispatch(bridgeId: string): Promise<{ jobs: JobOut[]; days: SimResult["days"] }> {
  "use cache";
  cacheLife("max");
  const r = await run();
  return { jobs: r.jobs.filter((j) => j.bridgeId === bridgeId), days: r.days };
}

export async function getDefaultRun(): Promise<SimResult> {
  return run();
}
