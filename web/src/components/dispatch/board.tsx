"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApprovalControl } from "@/components/approvals/approval-control";
import { DecisionPattern } from "@/components/dispatch/pattern";
import { planId, type ApprovalStatus } from "@/lib/approvals/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { WorkerRequest, WorkerResponse } from "@/lib/sim/worker";
import type { SimInput, SimParams } from "@/lib/sim/types";
import type { DispatchView, JobDetail } from "@/lib/workflows/view";
import { CrewLanes } from "./crew-lanes";
import { Delegation } from "./delegation";
import { KpiStrip } from "./kpi-strip";
import { ParamsPanel } from "./params-panel";
import { SectionBoundary } from "./section-boundary";
import { Tag } from "./tags";

const same = (a: SimParams, b: SimParams) => JSON.stringify(a) === JSON.stringify(b);

/** First day with nearly the most crews working: a good place to show the lanes running at once. */
function busiestDay(v: DispatchView): number {
  const active = v.cells.map((row) => row.filter((c) => c[0] === "working" || c[0] === "travelling").length);
  const peak = Math.max(0, ...active);
  return Math.max(0, active.findIndex((n) => n >= peak - 1));
}

export function DispatchBoard({ initial }: { initial: DispatchView }) {
  const [view, setView] = useState(initial);
  const [details, setDetails] = useState<Record<string, JobDetail> | null>(null); // re-runs only
  const [params, setParams] = useState(initial.params);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState(() => busiestDay(initial));
  const [selected, setSelected] = useState<number | null>(null);
  const worker = useRef<Worker | null>(null);
  const input = useRef<SimInput | null>(null);
  const reqId = useRef(0);
  const primed = useRef(false);
  // Tracked as state, not view === initial: router.refresh() after a sign-off hands down a fresh `initial` object.
  const [rerun, setRerun] = useState(false);
  const isDefault = !rerun;
  const [approvals, setApprovals] = useState<{ view: DispatchView; jobs: Record<string, ApprovalStatus>; plan: ApprovalStatus | null } | null>(null);
  const [approvalTick, setApprovalTick] = useState(0);
  const runParams = isDefault ? undefined : view.params;
  const plan = planId(view.params.quarterStart);

  useEffect(() => () => worker.current?.terminate(), []);

  // Approval status is request-time data: fetch it for whichever run is on screen (a re-run hashes differently).
  useEffect(() => {
    let live = true;
    const ask = (subjectType: string, ids: string[]) =>
      fetch("/api/approvals/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subjectType, ids, params: runParams }),
      }).then((r) => (r.ok ? (r.json() as Promise<Record<string, ApprovalStatus>>) : {}));
    const ids = view.jobs.filter((j) => j.crew).map((j) => j.id);
    Promise.all([ids.length ? ask("job", ids) : Promise.resolve({}), ask("plan", [plan])])
      .then(([jobs, p]) => live && setApprovals({ view, jobs, plan: (p as Record<string, ApprovalStatus>)[plan] ?? null }))
      .catch(() => live && setApprovals({ view, jobs: {}, plan: null }));
    return () => {
      live = false;
    };
  }, [view, runParams, plan, approvalTick]);
  const current = approvals?.view === view ? approvals : null;
  const refreshApprovals = useCallback(() => setApprovalTick((t) => t + 1), []);

  const run = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      if (!input.current) {
        const res = await fetch("/workflows/sim-input");
        if (!res.ok) throw new Error(`Could not load the simulation input (${res.status})`);
        input.current = (await res.json()) as SimInput;
      }
      if (!worker.current) worker.current = new Worker(new URL("../../lib/sim/worker.ts", import.meta.url), { type: "module" });
      const w = worker.current;
      const id = ++reqId.current;
      const first = !primed.current;
      const out = await new Promise<WorkerResponse>((resolve) => {
        const onMsg = (e: MessageEvent<WorkerResponse>) => {
          if (e.data.id !== id) return;
          w.removeEventListener("message", onMsg);
          resolve(e.data);
        };
        w.addEventListener("message", onMsg);
        w.postMessage({ id, params, ...(first ? { input: input.current! } : {}) } satisfies WorkerRequest);
      });
      primed.current = true;
      if (out.error || !out.view) throw new Error(out.error ?? "The run returned nothing");
      const selId = selected != null ? view.jobs[selected]?.id : null;
      setView(out.view);
      setRerun(true);
      setDetails(out.details ?? null);
      const ni = selId ? out.view.jobs.findIndex((j) => j.id === selId) : -1;
      setSelected(ni >= 0 ? ni : null);
      setDay((d) => Math.min(d, out.view!.days.length - 1));
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setRunning(false);
    }
  }, [params, selected, view]);

  const reset = () => {
    setView(initial);
    setRerun(false);
    setDetails(null);
    setParams(initial.params);
    setSelected(null);
  };

  const loadDetail = useCallback(
    async (jobId: string): Promise<JobDetail | null> => {
      if (details) return details[jobId] ?? null;
      const res = await fetch(`/workflows/trace?job=${encodeURIComponent(jobId)}`);
      return res.ok ? ((await res.json()) as JobDetail) : null;
    },
    [details],
  );

  const runLabel = isDefault ? "Default run" : "Your re-run";

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <section aria-labelledby="kpi-h" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="kpi-h" className="text-sm font-semibold">
              {runLabel}
            </h2>
            <Tag>Simulated</Tag>
            <span className="text-xs text-muted-foreground">
              Q1 2027 (Jan 4 to Apr 2), weather replay {view.params.weatherYear}, seed {view.params.seed} · ran in {view.ms} ms
              {!isDefault && " · changes against the default run"}
            </span>
          </div>
          <KpiStrip kpis={view.kpis} baseline={isDefault ? null : initial.kpis} />
          <div id="plan-approval" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2">
            <span className="text-sm">
              {isDefault ? "Quarter plan, default run" : "Quarter plan, your re-run"}{" "}
              <span className="text-xs text-muted-foreground">· delegations take effect only after the engineer approves the plan or each job</span>
            </span>
            <ApprovalControl
              className="ml-auto"
              subject={{ type: "plan", id: plan, params: runParams }}
              status={current?.plan}
              title={isDefault ? "Approve the quarter's plan (default run)" : "Approve the quarter's plan (your re-run)"}
              trigger="Approve the quarter's plan"
              onSigned={refreshApprovals}
            />
          </div>
        </section>

        <Card className="gap-3 rounded-lg shadow-none" id="lanes">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              2. Crew lanes, running in parallel <Tag>Simulated</Tag>
            </CardTitle>
            <CardDescription>
              One lane per crew agent on a shared clock. Each work day, every crew answers the same round of announcements at the same
              time, then works its own queue. Pick a day to see what each crew is doing; pick a cell to open that job&apos;s decision.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CrewLanes view={view} day={day} onDay={setDay} selected={selected} onSelect={setSelected} />
          </CardContent>
        </Card>

        <Card className="gap-3 rounded-lg shadow-none" id="delegation">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              3. Delegation <Tag>Simulated</Tag>
            </CardTitle>
            <CardDescription>
              Who each job was offered to, how every crew answered and why, the bids, the winner and the repair the decision layer applied.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Delegation
              view={view}
              params={runParams}
              approvals={current?.jobs ?? null}
              onSigned={refreshApprovals}
              selected={selected}
              onSelect={setSelected}
              loadDetail={loadDetail}
            />
          </CardContent>
        </Card>

        <section aria-label="4. Decision pattern" id="pattern">
          <SectionBoundary name="decision pattern">
            <DecisionPattern pattern={view.pattern} baseline={isDefault ? undefined : initial.pattern} />
          </SectionBoundary>
        </section>
      </div>

      <aside className="xl:sticky xl:top-4 xl:self-start">
        <Card className="gap-3 rounded-lg shadow-none">
          <CardHeader>
            <CardTitle className="text-sm">5. Re-run with other settings</CardTitle>
            <CardDescription>Runs in your browser. The default run stays as the comparison.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <ParamsPanel
              params={params}
              years={view.stormYears}
              running={running}
              dirty={!same(params, view.params)}
              isDefault={isDefault && same(params, initial.params)}
              onChange={setParams}
              onRun={run}
              onReset={reset}
            />
            {error && (
              <p role="alert" className="text-sm text-priority">
                {error}
              </p>
            )}
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
