// 1. Next actionable steps: desk actions with owners and due dates, plus the crew jobs the
// dispatch run delegated for the first weeks of the quarter. Safety first, then priority order.
import Link from "next/link";
import { Box, ExternalLink, FileText, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApprovalControl } from "@/components/approvals/approval-control";
import { StatusBadge } from "@/components/workflows/status-badge";
import type { ApprovalStatus } from "@/lib/approvals/types";
import type { NextItem } from "@/lib/workflows/next-steps";
import { cn } from "@/lib/utils";
import { Tag } from "./tags";

function SourceLink({ item }: { item: NextItem }) {
  const s = item.source;
  if (!s) return <span className="text-xs text-muted-foreground">None</span>;
  const pdf = s.href?.startsWith("/api/");
  const text = s.label.length > 64 ? `${s.label.slice(0, 61)}…` : s.label;
  return s.href ? (
    <a href={s.href} target={pdf ? "_blank" : undefined} rel={pdf ? "noreferrer" : undefined} className="text-xs underline-offset-4 hover:underline" title={`${s.label} (${s.ref})`}>
      {text}
      {pdf ? <FileText className="ml-1 inline size-3" aria-label="PDF" /> : <ExternalLink className="ml-1 inline size-3" aria-hidden />}
    </a>
  ) : (
    <span className="text-xs text-muted-foreground" title={s.ref}>
      {text}
    </span>
  );
}

/** A crew job counts as delegated only once an engineer has approved it (and the plan has not changed since). */
const isApproved = (a: ApprovalStatus | undefined) => a?.state === "approved" && !a.stale;

function Row({ item, rank, approval }: { item: NextItem; rank: number; approval: ApprovalStatus | undefined }) {
  return (
    <TableRow>
      <TableCell className={cn("w-10 text-right font-mono tabular-nums", item.safety && "border-l-2 border-l-priority")}>{rank}</TableCell>
      <TableCell className="whitespace-normal">
        <Link href={`/workflows/${encodeURIComponent(item.bridgeId)}`} className="font-mono underline-offset-4 hover:underline">
          {item.bdept}
        </Link>
        <span className="block text-xs text-muted-foreground">{item.town}</span>
      </TableCell>
      <TableCell className="max-w-96 whitespace-normal">
        <span className="flex items-start gap-1.5">
          {item.safety && <ShieldAlert className="mt-0.5 size-4 shrink-0 text-priority" strokeWidth={1.75} aria-label="Safety" />}
          <span>{item.title}</span>
        </span>
        {item.live && (
          <Link href={item.live} className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline">
            <Box className="size-3.5" aria-hidden />
            Open 3D work zone
          </Link>
        )}
      </TableCell>
      <TableCell className="whitespace-normal">
        <span className={cn(item.crew && "font-mono")}>{item.owner}</span>
        <span className="mt-0.5 flex flex-wrap gap-1">
          {item.tags.map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
        </span>
      </TableCell>
      <TableCell className="text-sm whitespace-normal">{item.when}</TableCell>
      <TableCell>
        {item.status.kind === "step" ? (
          <StatusBadge status={item.status.s} />
        ) : (
          <Badge variant="outline" className="rounded-sm">
            {isApproved(approval) ? "Delegated" : "Proposed"} · {item.status.text}
          </Badge>
        )}
      </TableCell>
      <TableCell className="min-w-56 whitespace-normal">
        {item.subject ? (
          <ApprovalControl
            subject={item.subject}
            status={approval}
            needsSignature={item.needsSignature}
            title={item.subject.type === "job" ? "Sign off this delegation" : "Sign off this safety action"}
          />
        ) : (
          <span className="text-xs text-muted-foreground">No sign-off needed</span>
        )}
      </TableCell>
      <TableCell className="max-w-64 whitespace-normal">
        <SourceLink item={item} />
      </TableCell>
    </TableRow>
  );
}

export function NextSteps({
  items,
  approvals = {},
  limit = 25,
  max = 100,
}: {
  items: NextItem[];
  /** Approval status by item key (request-time). */
  approvals?: Record<string, ApprovalStatus>;
  limit?: number;
  max?: number;
}) {
  const head = items.slice(0, limit);
  const rest = items.slice(limit, max);
  const beyond = items.length - Math.min(items.length, max);
  const header = (
    <TableHeader>
      <TableRow>
        <TableHead className="w-10 text-right text-xs">#</TableHead>
        <TableHead className="text-xs">Bridge</TableHead>
        <TableHead className="text-xs">Action</TableHead>
        <TableHead className="text-xs">Owner</TableHead>
        <TableHead className="text-xs">When</TableHead>
        <TableHead className="text-xs">Status</TableHead>
        <TableHead className="text-xs">Engineer approval</TableHead>
        <TableHead className="text-xs">Source</TableHead>
      </TableRow>
    </TableHeader>
  );
  if (!items.length) return <p className="text-sm text-muted-foreground">Nothing due now or this week.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-md border">
        <Table className="text-sm">
          {header}
          <TableBody>
            {head.map((it, i) => (
              <Row key={it.key} item={it} rank={i + 1} approval={approvals[it.key]} />
            ))}
          </TableBody>
        </Table>
      </div>
      {rest.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">Show the other {rest.length} actions</summary>
          <div className="mt-2 overflow-x-auto rounded-md border">
            <Table className="text-sm">
              {header}
              <TableBody>
                {rest.map((it, i) => (
                  <Row key={it.key} item={it} rank={limit + i + 1} approval={approvals[it.key]} />
                ))}
              </TableBody>
            </Table>
          </div>
        </details>
      )}
      {beyond > 0 && (
        <p className="text-xs text-muted-foreground">
          {beyond} more actions further down the order; open a bridge for its full list, or filter by region.
        </p>
      )}
    </div>
  );
}
