import Link from "next/link";
import { ArrowLeft, Box, ListChecks, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConditionBadge } from "@/components/condition-badge";
import { Term } from "@/components/term";
import { urgentFlags } from "@/lib/actions";
import type { BridgeSummary } from "@/lib/types";
import { formatNumber } from "./format";
import type { NbiExtra } from "./nbi-extra";

function Field({
  label,
  children,
  mono = true,
  className,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-0.5 bg-card px-3 py-2 ${className ?? ""}`}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={mono ? "font-mono text-sm tabular-nums" : "text-sm"}>{children}</dd>
    </div>
  );
}

export function BridgeHeader({ bridge, extra }: { bridge: BridgeSummary; extra: NbiExtra }) {
  const flags = urgentFlags(bridge);
  return (
    <header className="flex flex-col gap-3">
      <Link
        href="/bridges"
        className="inline-flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
        All bridges
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {bridge.bdept} · BIN {bridge.bin}
          </p>
          <h1 className="text-xl font-semibold">
            {bridge.facilityCarried || "Unnamed road"}
            <span className="font-normal text-muted-foreground"> over </span>
            {bridge.featureCrossed || "unnamed feature"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {bridge.town}
            {extra.district && ` · District ${extra.district}`} · {bridge.cluster}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConditionBadge condition={bridge.condition} />
          <Button asChild variant="outline" size="sm">
            <Link href={`/workflows/${bridge.id}`}>
              <ListChecks aria-hidden />
              Workflow
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href={`/live/${bridge.id}`}>
              <Box aria-hidden />
              Open 3D work zone
            </Link>
          </Button>
        </div>
      </div>

      {flags.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Act now">
          {flags.map((f) => (
            <li
              key={f}
              className="inline-flex items-center gap-1.5 rounded-sm bg-priority px-2 py-1 text-xs font-medium text-priority-foreground"
            >
              <TriangleAlert className="size-3.5" strokeWidth={1.75} aria-hidden />
              Act now: {f}
            </li>
          ))}
        </ul>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-4 xl:grid-cols-6">
        <Field label={<Term k="BR. DEPT. NO." />}>{bridge.bdept}</Field>
        <Field label={<Term k="BIN" />}>{bridge.bin}</Field>
        <Field label="Structure no. (Item 8)" className="col-span-2">
          {bridge.id}
        </Field>
        <Field label="Town" mono={false}>
          {bridge.town}
        </Field>
        <Field label="District (Item 2)">{extra.district ?? "N/A"}</Field>
        <Field label="Facility carried (Item 7)" mono={false} className="col-span-2 xl:col-span-3">
          {bridge.facilityCarried || "N/A"}
        </Field>
        <Field label="Feature intersected (Item 6A)" mono={false} className="col-span-2 xl:col-span-3">
          {bridge.featureCrossed || "N/A"}
        </Field>
        <Field label="Built / rebuilt (Items 27, 106)">
          {bridge.yearBuilt ?? "N/A"} / {bridge.yearReconstructed ?? "none"}
        </Field>
        <Field label={<Term k="ADT">ADT (Item 29)</Term>}>{formatNumber(bridge.adt)}</Field>
        <Field label="Trucks (Item 109)">{bridge.truckPct == null ? "N/A" : `${bridge.truckPct}%`}</Field>
        <Field label="Owner (Item 22)" mono={false}>
          {extra.owner ?? "N/A"}
        </Field>
        <Field label={<Term k="Item 41">Posting (Item 41)</Term>} mono={false} className="col-span-2">
          <span className="font-mono">{bridge.postingStatus || "N/A"}</span> {bridge.postingLabel}
        </Field>
      </dl>
    </header>
  );
}
