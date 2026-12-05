import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { connection } from "next/server";
import { SignatureView } from "@/components/approvals/signature-view";
import { statusesFor } from "@/lib/approvals/server";
import { DECISION_LABEL, PROTOTYPE_NOTE, fmtDateTime, planId, type ApprovalStatus } from "@/lib/approvals/types";
import { Skeleton } from "@/components/ui/skeleton";
import { PrintButton } from "@/components/workflows/print-button";
import { getSimInput } from "@/lib/sim/load";
import { getDefaultRun } from "@/lib/workflows/dispatch";
import { DECIDING_LABEL } from "@/lib/workflows/dispatch-types";
import { STATUS_LABEL, dayRange } from "@/lib/workflows/view";

export const metadata: Metadata = { title: "Delegated plan · BridgeWatch MA" };

export default function PrintPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[60svh] w-full" />}>
      <Plan />
    </Suspense>
  );
}

const approvedNow = (a: ApprovalStatus | undefined) => a?.state === "approved" && !a.stale;
const word = (a: ApprovalStatus | undefined) =>
  !a || a.state === "pending" ? "Proposed" : a.state === "approved" ? (a.stale ? "Approval stale" : a.viaPlan ? "Approved with the plan" : `Approved (${a.latest!.signer_name})`) : DECISION_LABEL[a.state];

/** The engineer's signature block: the signed record when approved, blank lines to sign by hand otherwise. */
function SignatureBlock({ status }: { status: ApprovalStatus | undefined }) {
  const r = status?.latest;
  const ok = approvedNow(status);
  return (
    <section aria-label="Engineer approval" className="break-inside-avoid rounded-md border p-3 text-sm">
      <h2 className="text-sm font-semibold">Engineer approval of the quarter&apos;s plan</h2>
      {ok && r ? (
        <div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
          <SignatureView method={r.signature_method} svg={r.signature_svg} name={r.signer_name} className="h-14" />
          <div className="flex flex-col text-xs">
            <span className="text-sm">
              {r.signer_name}, {r.signer_title}
              {r.pe_number && <span className="font-mono"> · PE {r.pe_number}</span>}
            </span>
            <span>Approved {fmtDateTime(r.created_at)} · record #{r.id}</span>
            <span className="text-muted-foreground">{r.intent_text}</span>
            <span className="font-mono break-all text-muted-foreground">Record hash {r.record_hash}</span>
            <span className="font-mono break-all text-muted-foreground">Signed snapshot {r.subject_hash}</span>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 text-xs">
            {status?.state === "approved" ? "The plan changed after it was approved; it needs a new signature." : `Status: ${word(status)}. Not authorised until signed.`}
          </p>
          <div className="mt-6 grid grid-cols-3 gap-6 text-xs text-muted-foreground">
            <span className="border-t pt-1">Signature</span>
            <span className="border-t pt-1">Name, title and PE number</span>
            <span className="border-t pt-1">Date</span>
          </div>
        </>
      )}
      <p className="mt-2 text-xs text-muted-foreground">{PROTOTYPE_NOTE}</p>
    </section>
  );
}

async function Plan() {
  await connection(); // approvals are request-time data
  const [run, input] = await Promise.all([getDefaultRun(), getSimInput()]);
  const [jobApprovals, planApprovals] = await Promise.all([
    statusesFor("job", run.jobs.filter((j) => j.crew).map((j) => j.id)),
    statusesFor("plan", [planId(run.params.quarterStart)]),
  ]);
  const planStatus = planApprovals[planId(run.params.quarterStart)];
  const bridges = new Map(input.bridges.map((b) => [b.id, b]));
  const crews = input.crews.map((c) => ({
    c,
    jobs: run.jobs.filter((j) => j.crew === c.id).sort((a, b) => (a.startDay ?? 0) - (b.startDay ?? 0)),
  }));
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 print:max-w-none">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link href="/workflows" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          Workflows
        </Link>
        <PrintButton label="Print plan" />
      </div>
      <div>
        <h1 className="text-xl font-semibold">{approvedNow(planStatus) ? "Delegated" : "Proposed"} crew plan, Q1 2027 (Simulated)</h1>
        <p className="text-sm text-muted-foreground">
          Default dispatch run: weather replay {run.params.weatherYear}, seed {run.params.seed}. {run.kpis.jobsDone} of {run.kpis.jobsTotal} jobs
          done; {run.kpis.delegated} proposed to a crew. Crew hours per job are Assumed.
        </p>
      </div>
      <SignatureBlock status={planStatus} />
      {crews.map(({ c, jobs }) => (
        <section key={c.id} className="break-inside-avoid-page">
          <h2 className="border-b pb-1 text-sm font-semibold">
            <span className="font-mono">{c.id}</span>{" "}
            <span className="font-normal text-muted-foreground">
              · {c.districtLabel} · {c.hoursPerWeek} h/week · booked through {c.bookedThrough}
              {c.assumed ? " · Assumed calendar" : ""} · {jobs.length} jobs
            </span>
          </h2>
          <table className="mt-1 w-full text-xs">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-medium">When</th>
                <th className="py-1 pr-2 font-medium">Bridge</th>
                <th className="py-1 pr-2 font-medium">Job</th>
                <th className="py-1 pr-2 font-medium">Status</th>
                <th className="py-1 pr-2 font-medium">Decided by</th>
                <th className="py-1 font-medium">Engineer approval</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className="border-t align-top">
                  <td className="py-1 pr-2 whitespace-nowrap">{dayRange(run.days, j.startDay, j.endDay)}</td>
                  <td className="py-1 pr-2">
                    <span className="font-mono">{bridges.get(j.bridgeId)?.bdept}</span> {bridges.get(j.bridgeId)?.town}
                  </td>
                  <td className="py-1 pr-2">{j.workType}</td>
                  <td className="py-1 pr-2">{STATUS_LABEL[j.status]}</td>
                  <td className="py-1 pr-2">{DECIDING_LABEL[j.decidedBy]}</td>
                  <td className="py-1">{word(jobApprovals[j.id])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
