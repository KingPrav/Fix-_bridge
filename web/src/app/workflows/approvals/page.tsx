import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Download, ShieldCheck, ShieldX } from "lucide-react";
import { RecordButton } from "@/components/approvals/approval-badge";
import { SignatureView } from "@/components/approvals/signature-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { allApprovals, verifyChain } from "@/lib/approvals/store";
import {
  DECISIONS,
  DECISION_LABEL,
  PROTOTYPE_NOTE,
  SUBJECT_LABEL,
  SUBJECT_TYPES,
  fmtDateTime,
  splitStepId,
  type ApprovalRecord,
  type Decision,
  type SubjectType,
} from "@/lib/approvals/types";
import { getDefaultRun } from "@/lib/workflows/dispatch";

export const metadata: Metadata = { title: "Approvals log · BridgeWatch MA" };

type SP = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function ApprovalsPage({ searchParams }: { searchParams: SP }) {
  return (
    <div className="flex flex-col gap-4">
      <Link href="/workflows" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        Workflows
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">Approvals log</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Every engineer decision on a crew job, safety step, bridge workflow or quarter plan, newest first. Records are only ever added: a
            revocation is a new record that points at the approval it withdraws. Each record carries the hash of the one before, so a changed or
            removed record breaks the chain. {PROTOTYPE_NOTE}
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <a href="/api/approvals/export">
            <Download aria-hidden />
            All records (CSV)
          </a>
        </Button>
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Log searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Log({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const type = (SUBJECT_TYPES as readonly string[]).includes(one(sp.type)) ? (one(sp.type) as SubjectType) : undefined;
  const decision = (DECISIONS as readonly string[]).includes(one(sp.decision)) ? (one(sp.decision) as Decision) : undefined;
  const q = one(sp.q).slice(0, 120);
  const chain = verifyChain();
  const rows = allApprovals({ subjectType: type, decision, q });
  const run = await getDefaultRun();
  const jobBridge = new Map(run.jobs.map((j) => [j.id, j.bridgeId]));

  return (
    <>
      <Card className="flex-row flex-wrap items-center gap-3 rounded-lg px-4 py-3 shadow-none">
        {chain.ok ? (
          <ShieldCheck className="size-5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        ) : (
          <ShieldX className="size-5 text-priority" strokeWidth={1.75} aria-hidden />
        )}
        <div className="flex flex-col">
          <span className="text-sm font-medium">{chain.ok ? `Chain intact: ${chain.count} records verified` : `Chain broken at record #${chain.brokenAt}`}</span>
          <span className="text-xs text-muted-foreground">
            {chain.ok
              ? chain.head
                ? <>Latest hash <span className="font-mono break-all">{chain.head}</span></>
                : "No records yet."
              : chain.reason}
          </span>
        </div>
        <a href="/api/approvals/verify" className="ml-auto text-xs underline-offset-4 hover:underline">
          Verify as JSON
        </a>
      </Card>

      <form className="flex flex-wrap items-end gap-2" action="/workflows/approvals">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Item
          <NativeSelect name="type" defaultValue={type ?? ""} size="sm">
            <NativeSelectOption value="">All items</NativeSelectOption>
            {SUBJECT_TYPES.map((t) => (
              <NativeSelectOption key={t} value={t}>
                {SUBJECT_LABEL[t]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Decision
          <NativeSelect name="decision" defaultValue={decision ?? ""} size="sm">
            <NativeSelectOption value="">All decisions</NativeSelectOption>
            {DECISIONS.map((d) => (
              <NativeSelectOption key={d} value={d}>
                {DECISION_LABEL[d]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Search
          <Input name="q" defaultValue={q} placeholder="Item id, signer or comment" className="h-8 w-64" />
        </label>
        <Button type="submit" size="sm" variant="outline">
          Filter
        </Button>
        {(type || decision || q) && (
          <Link href="/workflows/approvals" className="pb-1.5 text-xs underline-offset-4 hover:underline">
            Clear
          </Link>
        )}
        <span className="ml-auto pb-1.5 text-xs text-muted-foreground tabular-nums">{rows.length} records</span>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
          No records{type || decision || q ? " match these filters" : " yet. Sign off a delegation or the quarter plan on the Workflows page"}.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table className="text-sm">
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-right text-xs">#</TableHead>
                <TableHead className="text-xs">When</TableHead>
                <TableHead className="text-xs">Item</TableHead>
                <TableHead className="text-xs">Decision</TableHead>
                <TableHead className="text-xs">Signed by</TableHead>
                <TableHead className="text-xs">Signature</TableHead>
                <TableHead className="text-xs">Comment</TableHead>
                <TableHead className="text-xs">Record</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-right font-mono tabular-nums">{r.id}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDateTime(r.created_at)}</TableCell>
                  <TableCell className="max-w-72 whitespace-normal">
                    <span className="block text-xs text-muted-foreground">{SUBJECT_LABEL[r.subject_type]}</span>
                    <SubjectLink r={r} bridgeOf={jobBridge} />
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.decision === "approved" ? "secondary" : "outline"} className="rounded-sm">
                      {DECISION_LABEL[r.decision]}
                    </Badge>
                    {r.ref_id != null && <span className="block text-xs text-muted-foreground">withdraws #{r.ref_id}</span>}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {r.signer_name}
                    <span className="block text-xs text-muted-foreground">
                      {r.signer_title}
                      {r.pe_number && <span className="font-mono"> · PE {r.pe_number}</span>}
                    </span>
                  </TableCell>
                  <TableCell>
                    <SignatureView method={r.signature_method} svg={r.signature_svg} name={r.signer_name} className="h-9 text-xl" />
                    <span className="text-xs text-muted-foreground">{r.signature_method === "drawn" ? "Drawn" : "Typed"}</span>
                  </TableCell>
                  <TableCell className="max-w-64 text-xs whitespace-normal">{r.comment || <span className="text-muted-foreground">None</span>}</TableCell>
                  <TableCell>
                    <RecordButton record={r} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}

function SubjectLink({ r, bridgeOf }: { r: ApprovalRecord; bridgeOf: Map<string, string> }) {
  const id = <span className="font-mono text-xs break-all">{r.subject_id}</span>;
  let href: string | null = null;
  if (r.subject_type === "bridge-workflow") href = `/workflows/${encodeURIComponent(r.subject_id)}#sign-off`;
  else if (r.subject_type === "step") {
    const [b, s] = splitStepId(r.subject_id);
    href = `/workflows/${encodeURIComponent(b)}#${s}`;
  } else if (r.subject_type === "job") {
    const b = bridgeOf.get(r.subject_id);
    href = b ? `/workflows/${encodeURIComponent(b)}#dispatch` : null;
  } else href = "/workflows#plan-approval";
  return href ? (
    <Link href={href} className="underline-offset-4 hover:underline">
      {id}
    </Link>
  ) : (
    id
  );
}
