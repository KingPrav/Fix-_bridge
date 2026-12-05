import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Term } from "@/components/term";
import { urgentFlags } from "@/lib/actions";
import type { BridgeSummary } from "@/lib/types";

/** Lower sorts first: closures, then load capacity, then scour, then other Item 41 codes. */
function severity(b: BridgeSummary): number {
  if (b.postingStatus === "K") return 0;
  if (b.structuralEval != null && b.structuralEval <= 2) return 1;
  if (b.scourCritical) return 2;
  if (b.postingStatus === "P" || b.postingStatus === "R") return 3;
  return 4;
}

export function urgentBridges(bridges: BridgeSummary[]) {
  return bridges
    .map((b) => ({ b, flags: urgentFlags(b) }))
    .filter((x) => x.flags.length > 0)
    .sort(
      (x, y) =>
        severity(x.b) - severity(y.b) || (y.b.model?.probability ?? -1) - (x.b.model?.probability ?? -1),
    );
}

export function ActNow({ bridges }: { bridges: BridgeSummary[] }) {
  const items = urgentBridges(bridges);
  const closed = bridges.filter((b) => b.postingStatus === "K").length;
  const posted = bridges.filter((b) => b.postingStatus === "P" || b.postingStatus === "R").length;
  const otherStatus = bridges.filter((b) => ["B", "D", "E"].includes(b.postingStatus)).length;
  const lowEval = bridges.filter((b) => b.structuralEval != null && b.structuralEval <= 2).length;
  const scour = bridges.filter((b) => b.scourCritical).length;

  return (
    <Card className="gap-3 rounded-lg border-l-2 border-l-priority px-4 py-4 shadow-none">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <TriangleAlert className="size-4 text-priority" strokeWidth={1.75} aria-hidden />
          Act now
          <span className="font-mono font-medium tabular-nums text-priority">{items.length}</span>
        </h2>
        <p className="text-xs text-muted-foreground">
          These override the work plan: <span className="font-mono tabular-nums">{closed}</span> closed,{" "}
          <span className="font-mono tabular-nums">{posted}</span> load posted,{" "}
          <span className="font-mono tabular-nums">{otherStatus}</span> on shoring, temporary structure or
          pending action (<Term k="Item 41" />), <span className="font-mono tabular-nums">{lowEval}</span> with{" "}
          <Term k="Item 67">structural evaluation</Term> 2 or less,{" "}
          <span className="font-mono tabular-nums">{scour}</span> scour critical (<Term k="Item 113" />).
        </p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No closed, posted or scour-critical bridges in this region.
        </p>
      ) : (
        <ul className="grid max-h-64 grid-cols-1 gap-x-6 overflow-y-auto lg:grid-cols-2 2xl:grid-cols-3">
          {items.map(({ b, flags }) => (
            <li key={b.id} className="border-b border-border/60 py-1.5 last:border-b-0">
              <Link
                href={`/bridges/${encodeURIComponent(b.id)}`}
                className="group flex flex-col gap-0.5 text-sm"
              >
                <span className="flex items-baseline gap-2">
                  <span className="shrink-0 font-mono whitespace-nowrap tabular-nums group-hover:underline group-hover:underline-offset-4">
                    {b.bdept}
                  </span>
                  <span className="min-w-0 truncate">
                    {b.facilityCarried || "Unnamed"}{" "}
                    <span className="text-muted-foreground">over {b.featureCrossed || "n/a"}</span>
                  </span>
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {b.town} · <span className="text-foreground">{flags.join(" · ")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
