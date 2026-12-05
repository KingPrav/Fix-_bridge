import { SimulatedTag } from "@/components/condition-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { WorkOrder } from "@/lib/types";
import { formatDate } from "./format";

const LIMIT = 15;
const hours = (h: number | null) => (h == null ? "N/A" : h.toLocaleString("en-US"));

export function WorkOrdersCard({ workOrders }: { workOrders: WorkOrder[] }) {
  const open = workOrders.filter((w) => w.status !== "Closed");
  const closed = workOrders
    .filter((w) => w.status === "Closed")
    .sort((a, b) => (b.closed ?? b.opened).localeCompare(a.closed ?? a.opened));
  const ordered = [...open.sort((a, b) => b.opened.localeCompare(a.opened)), ...closed];
  const shown = ordered.slice(0, LIMIT);
  const more = ordered.length - shown.length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          Work orders <SimulatedTag />
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {open.length} open, {closed.length} closed. Simulated maintenance records, not MassDOT data.
        </p>
      </CardHeader>
      <CardContent>
        {ordered.length === 0 ? (
          <p className="text-sm text-muted-foreground">No work orders for this bridge.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs font-medium text-muted-foreground">Opened</TableHead>
                  <TableHead className="text-xs font-medium text-muted-foreground">Work type</TableHead>
                  <TableHead className="text-xs font-medium text-muted-foreground">Category</TableHead>
                  <TableHead className="text-xs font-medium text-muted-foreground">Crew</TableHead>
                  <TableHead className="text-xs font-medium text-muted-foreground">Status</TableHead>
                  <TableHead className="text-right text-xs font-medium text-muted-foreground">Est. hours</TableHead>
                  <TableHead className="text-right text-xs font-medium text-muted-foreground">Actual hours</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((w) => (
                  <TableRow key={w.id} className="h-9">
                    <TableCell className="font-mono tabular-nums">{formatDate(w.opened)}</TableCell>
                    <TableCell>{w.workType}</TableCell>
                    <TableCell>{w.category}</TableCell>
                    <TableCell>{w.crew}</TableCell>
                    <TableCell className={w.status === "Closed" ? "text-muted-foreground" : "font-medium"}>
                      {w.status}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{hours(w.estHours)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{hours(w.actualHours)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {more > 0 && (
              <p className="pt-2 text-xs text-muted-foreground">
                {more} more work order{more > 1 ? "s" : ""} not shown.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
