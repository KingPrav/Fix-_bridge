import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  DECLINE_LABEL,
  DECLINE_ORDER,
  WORK_TYPE_LABEL,
  type DeclineReason,
  type DecisionPattern,
  type MatrixCell,
  type WorkType,
} from "@/lib/workflows/dispatch-types";
import { diff, fmt } from "./summary";

const SHORT_TYPE: Record<WorkType, string> = {
  drains: "Drains",
  joints: "Joints",
  deck: "Deck",
  railing: "Railing",
  bearings: "Bearings",
  signs: "Signs",
  upkeep: "Upkeep",
  inspect: "Insp. access",
  structural: "Structural",
  specialty: "Coatings",
};

const SHORT_REASON: Record<DeclineReason, string> = {
  skill: "skill",
  district: "district",
  booked: "booked",
  winter: "winter",
  weather: "weather",
  hours: "hours",
  blocked: "closure",
};

const declineTotal = (c: MatrixCell) => DECLINE_ORDER.reduce((s, r) => s + c.declines[r], 0);

function topReason(c: MatrixCell): DeclineReason | null {
  let best: DeclineReason | null = null;
  for (const r of DECLINE_ORDER) if (c.declines[r] > 0 && (best == null || c.declines[r] > c.declines[best])) best = r;
  return best;
}

/** Neutral shade by share of offers won; capped so the printed numbers keep 4.5:1. */
function shade(c: MatrixCell): string | undefined {
  if (c.offered === 0 || c.won === 0) return undefined;
  const share = Math.min(1, c.won / c.offered);
  return `color-mix(in oklch, var(--foreground) ${Math.round(4 + share * 16)}%, var(--card))`;
}

export function MatrixTable({ pattern, baseline }: { pattern: DecisionPattern; baseline?: DecisionPattern }) {
  const { crews, cells } = pattern.matrix;
  const byKey = new Map(cells.map((c) => [`${c.crew}|${c.workType}`, c]));
  const baseByKey = baseline ? new Map(baseline.matrix.cells.map((c) => [`${c.crew}|${c.workType}`, c])) : null;
  const types = pattern.matrix.workTypes.filter((t) => cells.some((c) => c.workType === t && c.offered > 0));

  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto rounded-md border">
        <Table className="text-xs">
          <caption className="sr-only">
            Jobs won and declined by each crew for each work type (Simulated). Each cell gives jobs won, then
            declines and the most common decline reason.
          </caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="h-9 text-xs font-medium text-muted-foreground">
                Crew
              </TableHead>
              {types.map((t) => (
                <TableHead key={t} scope="col" className="h-9 text-right text-xs font-medium text-muted-foreground">
                  <abbr title={WORK_TYPE_LABEL[t]} className="no-underline">
                    {SHORT_TYPE[t]}
                  </abbr>
                </TableHead>
              ))}
              <TableHead scope="col" className="h-9 border-l text-right text-xs font-medium text-muted-foreground">
                Won
              </TableHead>
              <TableHead scope="col" className="h-9 text-right text-xs font-medium text-muted-foreground">
                Declined
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {crews.map((crew) => {
              const row = types.map((t) => byKey.get(`${crew}|${t}`));
              const won = row.reduce((s, c) => s + (c?.won ?? 0), 0);
              const declined = row.reduce((s, c) => s + (c ? declineTotal(c) : 0), 0);
              return (
                <TableRow key={crew} className="hover:bg-transparent">
                  <TableHead scope="row" className="h-auto py-1.5 font-mono text-xs font-medium text-foreground">
                    {crew}
                  </TableHead>
                  {types.map((t, i) => {
                    const c = row[i];
                    if (!c || c.offered === 0) {
                      return (
                        <TableCell key={t} className="py-1.5 text-right text-muted-foreground">
                          <span aria-label="Not offered">–</span>
                        </TableCell>
                      );
                    }
                    const dec = declineTotal(c);
                    const top = topReason(c);
                    const allDeclined = c.won === 0 && dec > 0;
                    const b = baseByKey?.get(`${crew}|${t}`);
                    const dWon = baseByKey ? diff(c.won, b?.won ?? 0) : null;
                    return (
                      <Tooltip key={t}>
                        <TooltipTrigger asChild>
                          <TableCell
                            tabIndex={0}
                            style={{ backgroundColor: shade(c) }}
                            className={cn(
                              "py-1.5 text-right align-top outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              allDeclined && "shadow-[inset_2px_0_0_var(--priority)]",
                            )}
                          >
                            <span className="block font-mono tabular-nums text-foreground">
                              {fmt(c.won)} won
                              {dWon && dWon !== "±0" && <span className="ml-1 text-muted-foreground">{dWon}</span>}
                            </span>
                            {dec > 0 && (
                              <span className="block font-mono tabular-nums text-foreground/80">
                                {fmt(dec)} {top ? SHORT_REASON[top] : "declined"}
                                {top && dec > c.declines[top] ? "+" : ""}
                              </span>
                            )}
                          </TableCell>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="grid gap-1 text-xs">
                          <span className="font-medium">
                            {crew}, {WORK_TYPE_LABEL[t]} (Simulated)
                          </span>
                          <span className="font-mono tabular-nums">
                            {fmt(c.offered)} offered · {fmt(c.bids)} bids · {fmt(c.counters)} counters · {fmt(c.won)} won
                          </span>
                          {DECLINE_ORDER.filter((r) => c.declines[r] > 0).map((r) => (
                            <span key={r}>
                              Declined, {DECLINE_LABEL[r].toLowerCase()}:{" "}
                              <span className="font-mono tabular-nums">{fmt(c.declines[r])}</span>
                              {b && <span className="ml-1 opacity-70">({diff(c.declines[r], b.declines[r])} vs default)</span>}
                            </span>
                          ))}
                          {dWon && <span>Won vs default: {dWon}</span>}
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                  <TableCell className="border-l py-1.5 text-right font-mono tabular-nums">{fmt(won)}</TableCell>
                  <TableCell className="py-1.5 text-right font-mono tabular-nums">{fmt(declined)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Darker cell = larger share of offers won.</span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-priority" aria-hidden />
          Every offer declined
        </span>
        <span>Second line: declines and the most common reason (+ when there were others).</span>
      </p>
    </div>
  );
}
