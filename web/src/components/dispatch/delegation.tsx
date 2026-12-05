"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Box, Search } from "lucide-react";
import { ApprovalControl } from "@/components/approvals/approval-control";
import { Input } from "@/components/ui/input";
import { jobNeedsSignature, type ApprovalStatus } from "@/lib/approvals/types";
import type { SimParams } from "@/lib/sim/types";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { DECIDING_LABEL, WORK_TYPE_LABEL } from "@/lib/workflows/dispatch-types";
import { STATUS_LABEL, dayRange, liveHref, type DispatchView, type JobDetail } from "@/lib/workflows/view";
import { cn } from "@/lib/utils";
import { Tag } from "./tags";
import { TraceTable } from "./trace-table";

interface Props {
  view: DispatchView;
  /** Re-run parameters, or undefined for the default run. */
  params: SimParams | undefined;
  /** Approval status per job id; null while loading. */
  approvals: Record<string, ApprovalStatus> | null;
  onSigned: () => void;
  selected: number | null;
  onSelect: (i: number) => void;
  loadDetail: (jobId: string) => Promise<JobDetail | null>;
}

type Filter = "all" | "delegated" | "contractor" | "not-done" | "conflict";

/** "Proposed" until an engineer approves it (and nothing changed since). */
function approvalWord(a: ApprovalStatus | undefined): string {
  if (!a) return "";
  if (a.state === "approved") return a.stale ? "Approval stale" : a.viaPlan ? "Approved with plan" : "Approved";
  if (a.state === "pending") return "Proposed";
  return a.state === "rejected" ? "Rejected" : "Revoked";
}

export function Delegation({ view, params, approvals, onSigned, selected, onSelect, loadDetail }: Props) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("delegated");
  const [detail, setDetail] = useState<{ id: string; d: JobDetail | null } | null>(null);
  const job = selected != null ? view.jobs[selected] : null;

  useEffect(() => {
    if (!job) return;
    let live = true;
    loadDetail(job.id).then((d) => live && setDetail({ id: job.id, d }));
    return () => {
      live = false;
    };
  }, [job, loadDetail]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return view.jobs
      .map((j, i) => ({ j, i }))
      .filter(({ j }) => {
        if (filter === "delegated" && !j.crew) return false;
        if (filter === "contractor" && !j.crew?.includes("CONTRACTOR")) return false;
        if (filter === "not-done" && j.status === "done") return false;
        if (filter === "conflict" && !["bridge-closure", "corridor", "contractor-pool", "crew-capacity"].includes(j.decidedBy)) return false;
        if (!s) return true;
        return `${j.bdept} ${j.town} ${j.bridgeName} ${j.workType} ${j.crew ?? ""} ${j.id}`.toLowerCase().includes(s);
      })
      .sort((a, b) => (a.j.startDay ?? 999) - (b.j.startDay ?? 999));
  }, [view.jobs, q, filter]);

  const loading = job && detail?.id !== job.id;
  const live = job ? liveHref(job.bridgeId, job.closure) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bridge, town, work or crew" className="h-8 pl-8" aria-label="Search jobs" />
          </div>
          <NativeSelect value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Which jobs" size="sm">
            <NativeSelectOption value="delegated">With a crew</NativeSelectOption>
            <NativeSelectOption value="contractor">To contractors</NativeSelectOption>
            <NativeSelectOption value="conflict">Settled by a conflict</NativeSelectOption>
            <NativeSelectOption value="not-done">Not done</NativeSelectOption>
            <NativeSelectOption value="all">All jobs</NativeSelectOption>
          </NativeSelect>
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">{rows.length} jobs</p>
        <ul className="flex max-h-[30rem] flex-col overflow-y-auto rounded-md border" aria-label="Jobs">
          {rows.slice(0, 300).map(({ j, i }) => (
            <li key={j.id} className="border-b last:border-b-0">
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-current={selected === i}
                className={cn("flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-muted/50", selected === i && "bg-accent")}
              >
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate">
                    <span className="font-mono">{j.bdept}</span> {j.town}
                  </span>
                  <span className="shrink-0 font-mono text-xs">{j.crew ?? "No crew"}</span>
                </span>
                <span className="truncate text-xs text-muted-foreground">{j.workType}</span>
                <span className="text-xs text-muted-foreground">
                  {dayRange(view.days, j.startDay, j.endDay)} · {STATUS_LABEL[j.status]}
                  {j.crew && approvals && (
                    <span className={cn(approvals[j.id]?.state === "approved" && !approvals[j.id]?.stale && "text-foreground")}> · {approvalWord(approvals[j.id])}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
          {rows.length > 300 && <li className="px-3 py-2 text-xs text-muted-foreground">Showing the first 300. Narrow the search.</li>}
        </ul>
      </div>

      <div className="min-w-0">
        {!job ? (
          <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
            Pick a job, here or on a crew lane, to see who it was offered to, how each crew answered, the bids and why the winner won.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">{job.workType}</h3>
                {job.simulated && <Tag>Simulated work order</Tag>}
                {job.assumed && <Tag>Assumed hours</Tag>}
              </div>
              <p className="text-sm text-muted-foreground">
                <Link href={`/workflows/${encodeURIComponent(job.bridgeId)}`} className="font-mono text-foreground underline-offset-4 hover:underline">
                  {job.bdept}
                </Link>{" "}
                {job.bridgeName}, {job.town} · {WORK_TYPE_LABEL[job.skill]} · {job.estHours} h estimated
              </p>
              <p className="text-sm">
                <span className="font-mono">{job.crew ?? "No crew"}</span> · {dayRange(view.days, job.startDay, job.endDay)} · {STATUS_LABEL[job.status]} ·{" "}
                <span className="text-muted-foreground">{DECIDING_LABEL[job.decidedBy]}</span>
                {live && (
                  <Link href={live} className="ml-2 inline-flex items-center gap-1 text-xs underline-offset-4 hover:underline">
                    <Box className="size-3.5" aria-hidden />
                    Open 3D work zone
                  </Link>
                )}
              </p>
            </div>
            {job.crew ? (
              <ApprovalControl
                subject={{ type: "job", id: job.id, params }}
                status={approvals?.[job.id]}
                needsSignature={jobNeedsSignature(job)}
                title="Sign off this delegation"
                trigger="Sign off this delegation"
                onSigned={onSigned}
                className="rounded-md border px-3 py-2"
              />
            ) : (
              <p className="text-xs text-muted-foreground">No crew took this job, so there is no delegation to sign.</p>
            )}
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading the decision trace…</p>
            ) : detail?.d ? (
              <TraceTable detail={detail.d} />
            ) : (
              <p className="text-sm text-muted-foreground">No trace for this job.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
