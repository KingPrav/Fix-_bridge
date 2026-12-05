"use client";

import Link from "next/link";
import { BadgeCheck, CircleX, History, PenLine, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DECISION_LABEL, fmtDate, fmtDateTime, type ApprovalRecord, type ApprovalStatus } from "@/lib/approvals/types";
import { cn } from "@/lib/utils";
import { SignatureView } from "./signature-view";


export interface BadgeOpts {
  /** Safety step or closure: say a signature is required, not just "pending". */
  needsSignature?: boolean;
  /** Crew job: an unapproved delegation is "Proposed". */
  job?: boolean;
}

/** Status words. Pending and stale take the one accent (orange outline); decided states stay neutral. */
export function approvalLabel(s: ApprovalStatus, o: BadgeOpts = {}): { text: string; attention: boolean } {
  const l = s.latest;
  if (s.state === "pending" || !l) {
    const base = o.needsSignature ? "Engineer signature required" : "Pending approval";
    return { text: o.job ? `Proposed · ${base}` : base, attention: true };
  }
  if (s.state === "approved" && s.stale) return { text: "Stale: plan changed since approval", attention: true };
  if (s.state === "approved" && s.viaPlan) return { text: `Approved with the quarter plan by ${l.signer_name}, ${fmtDate(l.created_at)}`, attention: false };
  if (s.state === "approved") return { text: `Approved by ${l.signer_name}, ${fmtDate(l.created_at)}`, attention: false };
  if (s.state === "rejected") return { text: `Rejected by ${l.signer_name}`, attention: false };
  return { text: `Revoked by ${l.signer_name}`, attention: false };
}

function Icon({ s }: { s: ApprovalStatus }) {
  if (s.state === "pending") return <PenLine aria-hidden />;
  if (s.state === "approved") return s.stale ? <History aria-hidden /> : <BadgeCheck aria-hidden />;
  if (s.state === "rejected") return <CircleX aria-hidden />;
  return <Undo2 aria-hidden />;
}

export function ApprovalBadge({ status, opts, className }: { status: ApprovalStatus; opts?: BadgeOpts; className?: string }) {
  const { text, attention } = approvalLabel(status, opts);
  const badge = (
    <Badge
      variant={status.state === "approved" && !status.stale ? "secondary" : "outline"}
      className={cn(
        "max-w-full rounded-sm whitespace-normal",
        attention && "border-priority text-foreground",
        status.state === "revoked" && "text-muted-foreground",
        className,
      )}
    >
      <Icon s={status} />
      {text}
    </Badge>
  );
  if (!status.latest) return badge;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex min-h-11 max-w-full items-center rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={`${text}. Show the signed record`}>
          {badge}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-96 max-w-[calc(100vw-2rem)]" align="start">
        <RecordDetails record={status.latest} status={status} />
      </PopoverContent>
    </Popover>
  );
}

/** The signed record: who, when, what it means, the signature, and the hashes that tie it to the snapshot and the chain. */
export function RecordDetails({ record: r, status }: { record: ApprovalRecord; status?: ApprovalStatus }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-col gap-0.5">
        <span className="font-semibold">
          {DECISION_LABEL[r.decision]} · record <span className="font-mono">#{r.id}</span>
        </span>
        <span className="text-sm text-muted-foreground">{fmtDateTime(r.created_at)} (server time)</span>
      </div>
      <div className="rounded-md border bg-background px-3 py-2">
        <SignatureView method={r.signature_method} svg={r.signature_svg} name={r.signer_name} />
        <p className="mt-1 border-t pt-1 text-sm">
          Signed by {r.signer_name}, {r.signer_title}
          {r.pe_number && <span className="font-mono"> · PE {r.pe_number}</span>}
          {r.signer_email && <span className="text-muted-foreground"> · {r.signer_email}</span>}
        </p>
        <p className="text-sm text-muted-foreground">{r.signature_method === "drawn" ? "Drawn" : "Typed"} electronic signature · consent given</p>
      </div>
      {r.comment && (
        <p className="text-sm">
          <span className="text-muted-foreground">Comment: </span>
          {r.comment}
        </p>
      )}
      {r.ref_id != null && <p className="text-sm text-muted-foreground">Withdraws approval #{r.ref_id}.</p>}
      <p className="text-sm text-muted-foreground">{r.intent_text}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Record hash</dt>
        <dd className="font-mono break-all">{r.record_hash}</dd>
        <dt className="text-muted-foreground">Signed snapshot</dt>
        <dd className="font-mono break-all">{r.subject_hash}</dd>
        {status?.stale && (
          <>
            <dt className="text-muted-foreground">Current snapshot</dt>
            <dd className="font-mono break-all">
              {status.currentHash}
              <span className="block font-sans text-foreground">Does not match: the plan changed after this decision.</span>
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">Previous hash</dt>
        <dd className="font-mono break-all">{r.prev_hash}</dd>
      </dl>
      <Link href={`/workflows/approvals?q=${encodeURIComponent(r.subject_id)}`} className="text-sm underline-offset-4 hover:underline">
        All records for this item
      </Link>
    </div>
  );
}

/** Short record hash that opens the full signed record (approvals log). */
export function RecordButton({ record }: { record: ApprovalRecord }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex min-h-11 items-center rounded-sm font-mono text-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={`Show signed record ${record.id}`}>
          {record.record_hash.slice(0, 12)}…
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-96 max-w-[calc(100vw-2rem)]" align="end">
        <RecordDetails record={record} />
      </PopoverContent>
    </Popover>
  );
}
