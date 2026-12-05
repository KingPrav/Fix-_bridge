import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowUpRight, ShieldAlert } from "lucide-react";
import { ApprovalSlot } from "@/components/approvals/slots";
import { PROTOTYPE_NOTE, stepNeedsSignature, stepSubjectId } from "@/lib/approvals/types";
import { ConditionBadge } from "@/components/condition-badge";
import { Term } from "@/components/term";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PrintButton } from "@/components/workflows/print-button";
import { WorkflowStepper } from "@/components/workflows/stepper";
import { BridgeDispatch } from "@/components/dispatch/bridge-dispatch";
import { ACTION_BANDS } from "@/lib/actions";
import { getAllBridgeIds } from "@/lib/data";
import { formatProbability } from "@/lib/priority";
import { getWorkflow } from "@/lib/workflows/data";
import { BLOCK_LABEL, URGENCY_LABEL, type BlockCode } from "@/lib/workflows/types";

export async function generateStaticParams() {
  const ids = await getAllBridgeIds();
  return ids.map((id) => ({ id }));
}

function decodeId(raw: string) {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export async function generateMetadata({ params }: PageProps<"/workflows/[id]">): Promise<Metadata> {
  const w = await getWorkflow(decodeId((await params).id));
  if (!w) return { title: "Workflow not found · BridgeWatch MA" };
  return { title: `Workflow: ${w.bridge.facilityCarried} (${w.bridge.bdept}) · BridgeWatch MA` };
}

export default function WorkflowPage({ params }: PageProps<"/workflows/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <WorkflowDetail params={params} />
    </Suspense>
  );
}

async function WorkflowDetail({ params }: Pick<PageProps<"/workflows/[id]">, "params">) {
  const w = await getWorkflow(decodeId((await params).id));
  if (!w) notFound();
  const b = w.bridge;
  const counts = { ready: 0, blocked: 0, waiting: 0, done: 0 };
  const reasons = new Map<BlockCode, number>();
  for (const s of w.steps) {
    counts[s.status.kind]++;
    if (s.status.kind === "blocked") reasons.set(s.status.code, (reasons.get(s.status.code) ?? 0) + 1);
  }
  const next = w.steps.find((s) => s.id === w.nextStepId);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link href="/workflows" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          Workflows
        </Link>
        <PrintButton label="Print checklist" />
      </div>

      <div className="flex flex-col gap-1">
        <p className="font-mono text-xs text-muted-foreground">
          <Term k="BR. DEPT. NO.">{b.bdept}</Term> · <Term k="BIN">{b.bin}</Term> · District {b.district ?? "unknown"} ·{" "}
          {b.cluster}
        </p>
        <h1 className="text-xl font-semibold">
          {b.facilityCarried} <span className="font-normal text-muted-foreground">over</span> {b.featureCrossed}
        </h1>
        <p className="text-sm text-muted-foreground">{b.town}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          <ConditionBadge condition={b.condition} />
          <span>
            Lowest rating <span className="font-mono">{b.lowestRating ?? "N/A"}</span>
          </span>
          <span className="text-muted-foreground">·</span>
          <span>{ACTION_BANDS[w.band].label}</span>
          <span className="text-muted-foreground">·</span>
          <span>
            Priority <span className="font-mono">{formatProbability(b.probability)}</span>
          </span>
          <span className="text-muted-foreground">·</span>
          <span className="font-medium">
            {w.urgency === "I" && <span className="mr-1 inline-block size-2 rounded-full bg-priority" aria-hidden />}
            Urgency: {URGENCY_LABEL[w.urgency]}
          </span>
          <Link
            href={`/bridges/${encodeURIComponent(w.bridgeId)}`}
            className="ml-auto inline-flex items-center gap-0.5 underline-offset-4 hover:underline print:hidden"
          >
            Bridge record
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </div>
        {w.flags.length > 0 && (
          <p className="mt-1 text-sm">
            <span className="mr-1.5 inline-block size-2 rounded-full bg-priority" aria-hidden />
            Act now: {w.flags.join(", ")}
          </p>
        )}
      </div>

      <Card className="grid gap-3 rounded-lg px-4 py-3 shadow-none sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">Next step</span>
          {next ? (
            <a href={`#${next.id}`} className="text-sm font-medium hover:underline">
              {next.title}
            </a>
          ) : (
            <span className="text-sm text-muted-foreground">Nothing open.</span>
          )}
          {next && (
            <span className="text-xs text-muted-foreground">
              {next.owner.label} · {next.due.text}
            </span>
          )}
        </div>
        <dl className="grid grid-cols-4 gap-3 text-xs">
          {(["ready", "blocked", "waiting", "done"] as const).map((k) => (
            <div key={k} className="flex flex-col">
              <dt className="text-muted-foreground capitalize">{k}</dt>
              <dd className="font-mono text-lg tabular-nums">{counts[k]}</dd>
            </div>
          ))}
        </dl>
        {reasons.size > 0 && (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Blocked by: {[...reasons].map(([c, n]) => `${BLOCK_LABEL[c]} (${n})`).join(", ")}
          </p>
        )}
      </Card>

      <Card className="gap-3 rounded-lg px-4 py-3 shadow-none" id="sign-off">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-semibold">Engineer sign-off</h2>
          <p className="text-xs text-muted-foreground">
            Nothing on this page is authorised until the responsible engineer signs it. Safety steps and closures need their own signature. {PROTOTYPE_NOTE}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">This bridge&apos;s workflow and its crew jobs</span>
          <Suspense fallback={<Skeleton className="h-8 w-72" />}>
            <ApprovalSlot type="bridge-workflow" id={w.bridgeId} title="Approve this bridge's workflow" trigger="Approve the workflow" />
          </Suspense>
        </div>
        {w.steps.some(stepNeedsSignature) && (
          <ul className="flex flex-col divide-y rounded-md border">
            {w.steps.filter(stepNeedsSignature).map((s) => (
              <li key={s.id} className="flex flex-col gap-1.5 px-3 py-2">
                <a href={`#${s.id}`} className="flex items-start gap-1.5 text-sm hover:underline">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                  {s.title}
                </a>
                <Suspense fallback={<Skeleton className="h-6 w-64" />}>
                  <ApprovalSlot type="step" id={stepSubjectId(w.bridgeId, s.id)} title="Sign off this safety action" needsSignature />
                </Suspense>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <BridgeDispatch bridgeId={w.bridgeId} steps={w.steps} />

      <WorkflowStepper workflow={w} />

      <p className="text-xs text-muted-foreground">
        Built by fixed rules as of {w.asOf}: same data, same steps. Handbook pages are printed page numbers; FHWA Coding
        Guide pages are PDF pages. Crew calendars and work orders are Simulated; dates and rates marked Assumed are
        working defaults. Not an official MassDOT work order.
      </p>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4" aria-busy="true" aria-label="Loading workflow">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-96 w-full" />
    </div>
  );
}
