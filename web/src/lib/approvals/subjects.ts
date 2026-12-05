// Server only: the canonical snapshot of exactly what an engineer approves, rebuilt from ids
// on the server. The subject hash is SHA-256 over this snapshot, so a re-run with other
// parameters, a different crew or other dates gives a different hash ("stale").
import { DEFAULT_PARAMS, runSim } from "@/lib/sim/engine";
import { getSimInput } from "@/lib/sim/load";
import type { JobOut, SimParams, SimResult } from "@/lib/sim/types";
import { getWorkflow } from "@/lib/workflows/data";
import { getDefaultRun } from "@/lib/workflows/dispatch";
import type { Step } from "@/lib/workflows/types";
import { canonical, hashOf, sha256 } from "./canonical";
import { jobNeedsSignature, planId, splitStepId, stepNeedsSignature, type SubjectType } from "./types";

export const runIdOf = (p: SimParams) => `run-${sha256(canonical(p)).slice(0, 12)}`;

const isDefault = (p?: SimParams) => !p || canonical(p) === canonical(DEFAULT_PARAMS);

const reruns = new Map<string, Promise<SimResult>>();

/** The default run (cached) or a re-run with the user's parameters (kept for the last few). */
export async function runFor(params?: SimParams): Promise<SimResult> {
  if (isDefault(params)) return getDefaultRun();
  const key = canonical(params);
  let r = reruns.get(key);
  if (!r) {
    r = getSimInput().then((input) => runSim(input, params!));
    reruns.set(key, r);
    if (reruns.size > 4) reruns.delete(reruns.keys().next().value!);
  }
  return r;
}

const src = (s: Step | undefined) => (s?.sources ?? []).map((x) => ({ label: x.label, ref: x.ref, kind: x.kind }));

export interface JobSummary {
  jobId: string;
  bridgeId: string;
  bdept: string;
  bridge: string;
  town: string;
  workType: string;
  stepTitle: string;
  crew: string | null;
  start: string | null;
  end: string | null;
  closure: JobOut["closure"];
  userCostPerDay: number | null; // Modelled
  simulated: boolean;
  assumed: boolean;
  safety: boolean;
  runId: string;
  seed: number;
  weatherYear: number;
  sources: { label: string; ref: string; kind: string }[];
}

function jobSnapshot(r: SimResult, j: JobOut, step: Step | undefined, bridge: { bdept: string; name: string; town: string } | undefined): JobSummary {
  return {
    jobId: j.id,
    bridgeId: j.bridgeId,
    bdept: bridge?.bdept ?? j.bridgeId,
    bridge: bridge?.name ?? "",
    town: bridge?.town ?? "",
    workType: j.workType,
    stepTitle: j.stepTitle,
    crew: j.crew,
    start: j.startDay != null ? r.days[j.startDay].date : null,
    end: j.endDay != null ? r.days[j.endDay].date : null,
    closure: j.closure,
    userCostPerDay: j.userCostPerDay == null ? null : Math.round(j.userCostPerDay),
    simulated: j.simulated,
    assumed: j.assumed,
    safety: jobNeedsSignature(j),
    runId: runIdOf(r.params),
    seed: r.params.seed,
    weatherYear: r.params.weatherYear,
    sources: src(step),
  };
}

export type Snapshot = { kind: SubjectType; params?: SimParams; [k: string]: unknown };

/** Snapshot of one subject, or null when the id does not exist. */
export async function snapshotFor(type: SubjectType, id: string, params?: SimParams): Promise<Snapshot | null> {
  if (type === "plan") {
    const r = await runFor(params);
    if (id !== planId(r.params.quarterStart)) return null;
    return {
      kind: "plan",
      planId: id,
      runId: runIdOf(r.params),
      params: r.params,
      jobs: r.jobs.filter((j) => j.crew).map((j) => [j.id, j.crew, j.startDay != null ? r.days[j.startDay].date : null, j.endDay != null ? r.days[j.endDay].date : null]),
      sources: ["simulated_crews_calendar (Simulated)", "simulated_work_orders (Simulated)", "Workflow rules (MassDOT BIH)"],
    };
  }
  if (type === "job") {
    const [r, input] = await Promise.all([runFor(params), getSimInput()]);
    const j = r.jobs.find((x) => x.id === id);
    if (!j) return null;
    const w = await getWorkflow(j.bridgeId);
    const b = input.bridges.find((x) => x.id === j.bridgeId);
    return { kind: "job", params: r.params, ...jobSnapshot(r, j, w?.steps.find((s) => s.id === j.stepId), b) };
  }
  if (type === "step") {
    const [bridgeId, stepId] = splitStepId(id);
    const w = bridgeId ? await getWorkflow(bridgeId) : null;
    const s = w?.steps.find((x) => x.id === stepId);
    if (!w || !s || !stepNeedsSignature(s)) return null;
    return {
      kind: "step",
      bridgeId,
      bdept: w.bridge.bdept,
      stepId: s.id,
      title: s.title,
      stage: s.stage,
      owner: s.owner.label,
      why: s.why,
      sources: src(s),
    };
  }
  const w = await getWorkflow(id);
  if (!w) return null;
  const r = await getDefaultRun();
  return {
    kind: "bridge-workflow",
    bridgeId: id,
    bdept: w.bridge.bdept,
    steps: w.steps.map((s) => [s.id, s.stage, s.title, s.owner.label]),
    runId: runIdOf(r.params),
    jobs: r.jobs.filter((j) => j.bridgeId === id).map((j) => [j.id, j.crew, j.startDay, j.endDay]),
  };
}

export async function subjectHash(type: SubjectType, id: string, params?: SimParams): Promise<string | null> {
  const s = await snapshotFor(type, id, params);
  return s ? hashOf(s) : null;
}

/** Hashes for many subjects of one type at once (one sim run, one workflow read per bridge). */
export async function subjectHashes(type: SubjectType, ids: string[], params?: SimParams): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (type === "job") {
    const [r, input] = await Promise.all([runFor(params), getSimInput()]);
    const want = new Set(ids);
    const bridges = new Map(input.bridges.map((b) => [b.id, b]));
    const wf = new Map<string, Awaited<ReturnType<typeof getWorkflow>>>();
    for (const j of r.jobs) {
      if (!want.has(j.id)) continue;
      if (!wf.has(j.bridgeId)) wf.set(j.bridgeId, await getWorkflow(j.bridgeId));
      const step = wf.get(j.bridgeId)?.steps.find((s) => s.id === j.stepId);
      out.set(j.id, hashOf({ kind: "job", params: r.params, ...jobSnapshot(r, j, step, bridges.get(j.bridgeId)) }));
    }
    return out;
  }
  for (const id of ids) {
    const h = await subjectHash(type, id, params);
    if (h) out.set(id, h);
  }
  return out;
}
