import { CircleAlert, CircleCheck, CircleMinus } from "lucide-react";
import { ConditionBadge } from "@/components/condition-badge";
import { Term } from "@/components/term";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { BridgeSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatMonth } from "./format";

// FHWA class words for a single 0–9 item: 7–9 Good, 5–6 Fair, 0–4 Poor.
function word(v: number) {
  if (v >= 7) return { label: "Good", Icon: CircleCheck, cls: "text-condition-good" };
  if (v >= 5) return { label: "Fair", Icon: CircleMinus, cls: "text-condition-fair" };
  return { label: "Poor", Icon: CircleAlert, cls: "text-condition-poor" };
}

function Cell({ item, name, value }: { item: string; name: string; value: number | null }) {
  const w = value == null ? null : word(value);
  return (
    <div className="flex flex-col gap-1 bg-card p-3">
      <dt className="flex flex-col">
        <span className="text-xs font-medium text-muted-foreground">
          <Term k={item} />
        </span>
        <span className="text-sm">{name}</span>
      </dt>
      <dd className="flex items-baseline gap-2">
        <span className="font-mono text-2xl font-medium tabular-nums">{value ?? "N"}</span>
        {w ? (
          <span className={cn("inline-flex items-center gap-1 text-xs font-medium", w.cls)}>
            <w.Icon className="size-3.5 self-center" strokeWidth={1.75} aria-hidden />
            {w.label}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Not applicable</span>
        )}
      </dd>
    </div>
  );
}

export function ConditionSummary({ bridge }: { bridge: BridgeSummary }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Condition summary</CardTitle>
        <p className="text-xs text-muted-foreground">
          NBI 2025 record. Each item is rated 0 to 9: 7–9 Good, 5–6 Fair, 4 or below Poor. N means the item does
          not apply to this structure.
        </p>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <dl className="grid grid-cols-2 content-start gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-3 2xl:grid-cols-6">
          <Cell item="Item 58" name="Deck" value={bridge.deck} />
          <Cell item="Item 59" name="Superstructure" value={bridge.superstructure} />
          <Cell item="Item 60" name="Substructure" value={bridge.substructure} />
          <Cell item="Item 61" name="Channel" value={bridge.channel} />
          <Cell item="Item 62" name="Culvert" value={bridge.culvert} />
          <Cell item="Item 67" name="Structural evaluation" value={bridge.structuralEval} />
        </dl>

        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">
            <Term k="Good / Fair / Poor">Overall</Term>
          </dt>
          <dd className="flex items-center justify-end gap-2">
            <span className="font-mono text-xs whitespace-nowrap tabular-nums text-muted-foreground">
              lowest {bridge.lowestRating ?? "N/A"}
            </span>
            <ConditionBadge condition={bridge.condition} />
          </dd>
          <dt className="text-muted-foreground">Last inspection (Item 90)</dt>
          <dd className="text-right font-mono tabular-nums">{formatMonth(bridge.lastInspection)}</dd>
          <dt className="text-muted-foreground">
            Frequency (<Term k="Item 91" />)
          </dt>
          <dd className="text-right font-mono tabular-nums">
            {bridge.inspectFreqMonths == null ? "N/A" : `${bridge.inspectFreqMonths} months`}
          </dd>
          <dt className="text-muted-foreground">Next due</dt>
          <dd className="text-right font-mono whitespace-nowrap tabular-nums">
            {formatMonth(bridge.nextInspectionDue)}
            {bridge.inspectionOverdue && (
              <span className="ml-1 font-sans font-medium text-priority">(overdue)</span>
            )}
          </dd>
          <dt className="text-muted-foreground">
            Scour (<Term k="Item 113" />)
          </dt>
          <dd className="text-right font-mono tabular-nums">{bridge.scourCode ?? "N/A"}</dd>
          <dd className="col-span-2 pt-1 text-xs text-muted-foreground">
            Next due is the last inspection date plus the Item 91 frequency.
          </dd>
        </dl>
      </CardContent>
    </Card>
  );
}
