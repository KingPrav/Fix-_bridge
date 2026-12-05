import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Download, FileSignature, Printer } from "lucide-react";
import { DispatchBoard } from "@/components/dispatch/board";
import { NextSteps } from "@/components/dispatch/next-steps";
import { Tag } from "@/components/dispatch/tags";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CLUSTERS, parseCluster } from "@/lib/data";
import { getDefaultRun, getDispatchView } from "@/lib/workflows/dispatch";
import { getWorkflows } from "@/lib/workflows/data";
import { statusesFor } from "@/lib/approvals/server";
import type { ApprovalStatus } from "@/lib/approvals/types";
import { nextSteps } from "@/lib/workflows/next-steps";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Workflows · BridgeWatch MA" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function WorkflowsPage({ searchParams }: { searchParams: SP }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">Workflows</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            What to do next, who does it, and how the crew work for Q1 2027 was handed out. Desk actions come from the MassDOT
            handbook rules; crew work goes to the crew agents, who all answer each round of offers at once. The decision layer gives
            each job to the best bid and settles clashes between them.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/workflows/export">
              <Download aria-hidden />
              Delegated plan (CSV)
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/workflows/approvals">
              <FileSignature aria-hidden />
              Approvals log
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/workflows/print">
              <Printer aria-hidden />
              Print view
            </Link>
          </Button>
        </div>
      </div>

      <Card className="gap-3 rounded-lg shadow-none" id="next">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            1. Next actionable steps
            <Suspense>
              <ClusterTabs searchParams={searchParams} />
            </Suspense>
          </CardTitle>
          <CardDescription>
            Due now or this week at the desk, plus the crew work proposed for the first three weeks of the quarter. A crew job stays
            Proposed until the responsible engineer signs it off; safety steps and closures need a signature before anyone acts. Safety
            items come first (orange edge), then bridges in decision-tree order. Each row links the handbook page, report page or data
            behind it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<Skeleton className="h-96 w-full" />}>
            <NextList searchParams={searchParams} />
          </Suspense>
        </CardContent>
      </Card>

      <Suspense fallback={<Skeleton className="h-[60svh] w-full" />}>
        <Board />
      </Suspense>

      <p className="text-xs text-muted-foreground">
        Crew calendars and work orders are <Tag>Simulated</Tag>; crew hours per job, penalties, the corridor radius and the overtime
        pool are <Tag>Assumed</Tag>; road-user cost is <Tag>Modelled</Tag> with the shared work-zone traffic model. A fixed seed makes
        every run repeatable. Not an official MassDOT work plan.
      </p>
    </div>
  );
}

async function ClusterTabs({ searchParams }: { searchParams: SP }) {
  const cluster = parseCluster((await searchParams).cluster);
  const opts = [undefined, ...CLUSTERS];
  return (
    <nav aria-label="Region" className="ml-auto flex gap-1 text-xs font-normal">
      {opts.map((c) => (
        <Link
          key={c ?? "all"}
          href={c ? `/workflows?cluster=${encodeURIComponent(c)}` : "/workflows"}
          aria-current={cluster === c ? "page" : undefined}
          className={cn("rounded-sm border px-2 py-1 hover:bg-muted", cluster === c && "bg-accent text-foreground")}
        >
          {c ?? "All regions"}
        </Link>
      ))}
    </nav>
  );
}

async function NextList({ searchParams }: { searchParams: SP }) {
  const cluster = parseCluster((await searchParams).cluster);
  const [workflows, run] = await Promise.all([getWorkflows(cluster), getDefaultRun()]);
  const all = nextSteps(workflows, run);
  const items = all.slice(0, 100); // NextSteps shows at most 100
  // Approval status is request-time data (the approvals file), read here, never cached.
  const ids = (t: "job" | "step") => items.flatMap((it) => (it.subject?.type === t ? [it.subject.id] : []));
  const [jobs, steps] = await Promise.all([statusesFor("job", ids("job")), statusesFor("step", ids("step"))]);
  const approvals: Record<string, ApprovalStatus> = {};
  for (const it of items) {
    const st = it.subject && (it.subject.type === "job" ? jobs : steps)[it.subject.id];
    if (st) approvals[it.key] = st;
  }
  return <NextSteps items={all} approvals={approvals} />;
}

async function Board() {
  const view = await getDispatchView();
  return <DispatchBoard initial={view} />;
}
