import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTION_BANDS, type ActionBand } from "@/lib/actions";
import { cn } from "@/lib/utils";

const head = "h-9 px-3 text-xs font-medium text-muted-foreground";
const ORDER: ActionBand[] = ["cyclical", "condition", "rehab"];

export interface BandCount {
  total: number;
  flagged: number; // tree probability >= 50%
}

/** FHWA action bands next to how many focus bridges fall in each and how many the tree flags. */
export function FhwaBands({ counts }: { counts: Record<ActionBand, BandCount> }) {
  return (
    <Table className="tabular-nums">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={head}>Action band</TableHead>
          <TableHead className={head}>Trigger</TableHead>
          <TableHead className={head}>Typical work</TableHead>
          <TableHead className={cn(head, "text-right")}>Focus bridges</TableHead>
          <TableHead className={cn(head, "text-right")}>Flagged by the tree</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ORDER.map((b) => {
          const band = ACTION_BANDS[b];
          return (
            <TableRow key={b}>
              <TableCell className="px-3 py-2 align-top font-medium whitespace-nowrap">{band.label}</TableCell>
              <TableCell className="min-w-44 px-3 py-2 align-top whitespace-normal">
                {band.nbi}
                <div className="text-xs text-muted-foreground">{band.cs}</div>
              </TableCell>
              <TableCell className="px-3 py-2 align-top whitespace-normal text-muted-foreground">
                {band.examples}
              </TableCell>
              <TableCell className="px-3 py-2 text-right align-top font-mono">{counts[b].total}</TableCell>
              <TableCell className="px-3 py-2 text-right align-top font-mono">{counts[b].flagged}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
