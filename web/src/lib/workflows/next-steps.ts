// The ranked "do this now / this week" list: desk actions from the workflow rules plus the
// crew jobs the dispatch run delegated for the first weeks of the quarter. Safety first,
// then decision-tree order (the order of getBridges), then date.
import { jobNeedsSignature, stepNeedsSignature, stepSubjectId, type SubjectType } from "@/lib/approvals/types";
import type { JobOut, SimResult } from "@/lib/sim/types";
import { addDays } from "./calendar";
import type { Source, StepStatus, Workflow } from "./types";
import { STATUS_LABEL, dayRange, liveHref } from "./view";

export interface NextItem {
  key: string;
  bridgeId: string;
  bdept: string;
  town: string;
  facility: string;
  safety: boolean;
  title: string;
  owner: string;
  crew: boolean; // owner is a delegated crew (Simulated)
  when: string;
  sortDate: string;
  status: { kind: "step"; s: StepStatus } | { kind: "job"; text: string; done: boolean };
  source: Source | null;
  live: string | null;
  tags: string[];
  /** What the engineer signs for this row: crew jobs, and safety or closure steps. */
  subject: { type: Extract<SubjectType, "job" | "step">; id: string } | null;
  /** Safety step or closure: an engineer's signature is required before anyone acts. */
  needsSignature: boolean;
}

/** Crew jobs that start in the first weeks of the quarter count as "this week" for the crews. */
const CREW_WEEKS = 3;

export function nextSteps(workflows: Workflow[], run: Pick<SimResult, "jobs" | "days">): NextItem[] {
  const jobsBy = new Map<string, JobOut[]>();
  for (const j of run.jobs) (jobsBy.get(j.bridgeId) ?? jobsBy.set(j.bridgeId, []).get(j.bridgeId)!).push(j);
  const out: (NextItem & { order: number })[] = [];
  workflows.forEach((w, order) => {
    const horizon = addDays(w.asOf, 7);
    const b = w.bridge;
    const base = { bridgeId: w.bridgeId, bdept: b.bdept, town: b.town, facility: b.facilityCarried, order };
    for (const s of w.steps) {
      if (s.work?.length) continue; // crew work goes through dispatch below
      if (s.status.kind !== "ready" && s.status.kind !== "blocked") continue;
      const dueSoon = s.due.overdue || (s.due.date != null && s.due.date <= horizon);
      if (!dueSoon && s.stage !== "safety") continue;
      out.push({
        ...base,
        key: `${w.bridgeId}|${s.id}`,
        safety: s.stage === "safety",
        title: s.title,
        owner: s.owner.label,
        crew: false,
        when: s.due.text,
        sortDate: s.due.date ?? w.asOf,
        status: { kind: "step", s: s.status },
        source: s.sources.find((x) => x.href) ?? s.sources[0] ?? null,
        live: null,
        tags: [...(s.tags ?? []), ...(s.due.assumed ? ["Assumed date"] : [])],
        subject: stepNeedsSignature(s) ? { type: "step", id: stepSubjectId(w.bridgeId, s.id) } : null,
        needsSignature: stepNeedsSignature(s),
      });
    }
    for (const j of jobsBy.get(w.bridgeId) ?? []) {
      if (!j.crew || j.startDay == null || j.startDay >= CREW_WEEKS * 5) continue;
      const step = w.steps.find((s) => s.id === j.stepId);
      out.push({
        ...base,
        key: `${w.bridgeId}|${j.id}`,
        safety: j.stream === "safety",
        title: j.workType,
        owner: j.crew,
        crew: true,
        when: dayRange(run.days, j.startDay, j.endDay),
        sortDate: run.days[j.startDay].date,
        status: { kind: "job", text: STATUS_LABEL[j.status], done: j.status === "done" },
        source: step?.sources.find((x) => x.href) ?? step?.sources[0] ?? null,
        live: liveHref(j.bridgeId, j.closure),
        tags: ["Simulated", ...(j.assumed ? ["Assumed hours"] : [])],
        subject: { type: "job", id: j.id },
        needsSignature: jobNeedsSignature(j),
      });
    }
  });
  out.sort((a, b) => Number(b.safety) - Number(a.safety) || a.order - b.order || a.sortDate.localeCompare(b.sortDate));
  return out;
}
