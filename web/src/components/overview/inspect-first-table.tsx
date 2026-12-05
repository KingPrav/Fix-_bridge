import Link from "next/link";
import { ConditionBadge } from "@/components/condition-badge";
import { Term } from "@/components/term";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ACTION_BANDS, actionBand, urgentFlags } from "@/lib/actions";
import { formatProbability, ruleLabel } from "@/lib/priority";
import { cn } from "@/lib/utils";
import type { BridgeSummary } from "@/lib/types";

const ATTENTION_RANKS = 5;
const head = "h-9 px-3 text-xs font-medium text-muted-foreground";

/** Which NBI item holds the lowest rating, e.g. "Item 59". Culvert (Item 62) when that is the lowest. */
function lowestItem(b: BridgeSummary): string | null {
  if (b.lowestRating == null) return null;
  const items: [number | null, string][] = [
    [b.deck, "Item 58"],
    [b.superstructure, "Item 59"],
    [b.substructure, "Item 60"],
    [b.culvert, "Item 62"],
  ];
  return items.find(([v]) => v === b.lowestRating)?.[1] ?? null;
}

export function InspectFirstTable({ bridges }: { bridges: BridgeSummary[] }) {
  if (!bridges.length) {
    return <p className="px-3 py-6 text-sm text-muted-foreground">No bridges in this region.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(head, "w-10 text-right")}>Rank</TableHead>
          <TableHead className={head}>
            <Term k="BR. DEPT. NO." /> / <Term k="BIN" />
          </TableHead>
          <TableHead className={head}>Facility over feature</TableHead>
          <TableHead className={head}>
            <Term k="Good / Fair / Poor">Condition</Term>
          </TableHead>
          <TableHead className={cn(head, "text-right")}>
            <Term k="NBI">Lowest NBI</Term>
          </TableHead>
          <TableHead className={head}>Action band</TableHead>
          <TableHead className={cn(head, "text-right")}>
            <Term k="Priority Review">Priority</Term>
          </TableHead>
          <TableHead className={head}>Rule on real ratings</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {bridges.map((b, i) => {
          const rank = i + 1;
          const item = lowestItem(b);
          const flags = urgentFlags(b);
          return (
            <TableRow key={b.id} className="align-top hover:bg-muted/50">
              <TableCell
                className={cn(
                  "px-3 py-2 text-right font-mono tabular-nums",
                  rank <= ATTENTION_RANKS
                    ? "border-l-2 border-l-priority font-medium text-priority"
                    : "border-l-2 border-l-transparent text-muted-foreground",
                )}
              >
                {rank}
              </TableCell>
              <TableCell className="px-3 py-2 font-mono tabular-nums">
                <Link
                  href={`/bridges/${encodeURIComponent(b.id)}`}
                  className="underline-offset-4 hover:underline"
                >
                  {b.bdept}
                </Link>
                <span className="block text-xs text-muted-foreground">{b.bin}</span>
              </TableCell>
              <TableCell className="max-w-72 px-3 py-2 whitespace-normal">
                <div className="truncate">
                  {b.facilityCarried || "Unnamed"}{" "}
                  <span className="text-muted-foreground">over {b.featureCrossed || "n/a"}</span>
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {b.town}
                  {flags.length > 0 && <span className="text-foreground"> · {flags.join(" · ")}</span>}
                </div>
              </TableCell>
              <TableCell className="px-3 py-2">
                <ConditionBadge condition={b.condition} />
              </TableCell>
              <TableCell className="px-3 py-2 text-right whitespace-nowrap">
                <span className="font-mono tabular-nums">{b.lowestRating ?? "—"}</span>
                {item && (
                  <span className="block text-xs text-muted-foreground">
                    <Term k={item} />
                  </span>
                )}
              </TableCell>
              <TableCell className="px-3 py-2 text-xs whitespace-nowrap">
                {ACTION_BANDS[actionBand(b)].short}
              </TableCell>
              <TableCell className="px-3 py-2 text-right font-mono tabular-nums">
                {formatProbability(b.model?.probability)}
              </TableCell>
              <TableCell className="px-3 py-2 text-xs whitespace-normal text-muted-foreground">
                <span className={cn(b.model?.actual === 1 && "font-medium text-foreground")}>
                  {ruleLabel(b.model?.actual)}
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
