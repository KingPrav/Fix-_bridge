// Per-bridge delegation (Simulated): which crew each job went to, when, and the decision trace.
import Link from "next/link";
import { Suspense } from "react";
import { ApprovalSlot } from "@/components/approvals/slots";
import { Skeleton } from "@/components/ui/skeleton";
import { jobNeedsSignature } from "@/lib/approvals/types";
import { Box } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getBridgeDispatch } from "@/lib/workflows/dispatch";
import { DECIDING_LABEL } from "@/lib/workflows/dispatch-types";
import type { Step } from "@/lib/workflows/types";
import { STATUS_LABEL, dayRange, jobDetail, liveHref } from "@/lib/workflows/view";
import { Tag } from "./tags";
import { TraceTable } from "./trace-table";

export async function BridgeDispatch({ bridgeId, steps }: { bridgeId: string; steps: Step[] }) {
  const { jobs, days } = await getBridgeDispatch(bridgeId);
  const sorted = [...jobs].sort((a, b) => (a.startDay ?? 999) - (b.startDay ?? 999));
  return (
    <Card className="gap-3 rounded-lg shadow-none" id="dispatch">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          Crew work and who it was delegated to <Tag>Simulated</Tag>
        </CardTitle>
        <CardDescription>
          The crew steps below were proposed to the crew agents in the default Q1 2027 run. Each delegation stays Proposed until the engineer
          signs it off. Open a job to see every crew&apos;s answer, the bids and why the winner won.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground">No crew work for this bridge in the quarter: its steps sit with the engineer or the inspection team.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {sorted.map((j) => {
              const live = liveHref(j.bridgeId, j.closure);
              const step = steps.find((s) => s.id === j.stepId);
              return (
                <li key={j.id}>
                  <details className="group px-3 py-2">
                    <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <span className="text-sm font-medium">{j.workType}</span>
                      <span className="font-mono text-sm">{j.crew ?? "No crew"}</span>
                      <span className="text-sm">{dayRange(days, j.startDay, j.endDay)}</span>
                      <span className="text-xs text-muted-foreground">
                        {STATUS_LABEL[j.status]} · {DECIDING_LABEL[j.decidedBy]}
                      </span>
                      {j.simulated && <Tag>Simulated work order</Tag>}
                      {j.assumed && <Tag>Assumed hours</Tag>}
                      <span className="ml-auto text-xs text-muted-foreground group-open:hidden">Show decision</span>
                    </summary>
                    <div className="mt-3 flex flex-col gap-2">
                      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        {step && (
                          <a href={`#${step.id}`} className="underline-offset-4 hover:underline">
                            Step: {step.title}
                          </a>
                        )}
                        {live && (
                          <Link href={live} className="inline-flex items-center gap-1 text-foreground underline-offset-4 hover:underline">
                            <Box className="size-3.5" aria-hidden />
                            Open 3D work zone
                          </Link>
                        )}
                        {j.userCostPerDay ? <span>Lane closure delay about ${Math.round(j.userCostPerDay).toLocaleString("en-US")} a weekday (Modelled)</span> : null}
                      </p>
                      {j.status !== "done" && j.whyNot.length > 0 && <p className="text-sm">Why not done: {j.whyNot[j.whyNot.length - 1]}</p>}
                      <TraceTable detail={jobDetail(j)} maxRounds={6} />
                    </div>
                  </details>
                  {j.crew && (
                    <div className="px-3 pb-2">
                      <Suspense fallback={<Skeleton className="h-8 w-72" />}>
                        <ApprovalSlot type="job" id={j.id} title="Sign off this delegation" trigger="Sign off this delegation" needsSignature={jobNeedsSignature(j)} />
                      </Suspense>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
