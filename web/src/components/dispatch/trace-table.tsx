// Decision trace of one job (Simulated): for each announcement round, every candidate
// crew's response, reason and bid, the winner, why the others lost, and the repair.
// No hooks: renders on the server (/workflows/[id]) and in the client board.
import { ArrowRight, Check, OctagonAlert, Wrench } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  CONFLICT_LABEL,
  DECIDING_LABEL,
  type ResponseOutcome,
  type TraceResponse,
  type TraceRound,
} from "@/lib/workflows/dispatch-types";
import { fmtDay, type JobDetail } from "@/lib/workflows/view";
import { cn } from "@/lib/utils";

const OUTCOME: Record<ResponseOutcome, string> = {
  won: "Won",
  "counter-won": "Won (split)",
  "lost-bid": "Lost on bid",
  "lost-conflict": "Lost a conflict",
  declined: "Declined",
  "counter-lost": "Counter not taken",
};

const h = (n: number) => n.toFixed(1);

function Response({ r }: { r: TraceResponse }) {
  const won = r.outcome === "won" || r.outcome === "counter-won";
  const other = r.bid ? r.bid.crossDistrictH + r.bid.contractorPremiumH + r.bid.preferredCrewH : 0;
  return (
    <TableRow className={cn(won && "bg-muted/60")}>
      <TableCell className="font-mono">{r.crew}</TableCell>
      <TableCell>{r.kind === "bid" ? "Bid" : r.kind === "counter" ? `Counter: ${r.offerH ?? 0} h` : "Decline"}</TableCell>
      <TableCell className="max-w-72 text-xs whitespace-normal text-muted-foreground">
        {r.kind === "decline" ? r.detail : r.conflict ? CONFLICT_LABEL[r.conflict.rule] : r.detail}
      </TableCell>
      <TableCell className="text-right font-mono tabular-nums">{r.bid ? h(r.bid.travelH) : ""}</TableCell>
      <TableCell className="text-right font-mono tabular-nums" title={r.bid ? `${h(r.bid.estH)} h est. × ${r.bid.speed} speed` : undefined}>
        {r.bid ? `${h(r.bid.estH)}×${r.bid.speed.toFixed(2)}` : ""}
      </TableCell>
      <TableCell className="text-right font-mono tabular-nums">{r.bid && r.bid.overtimeH ? `${h(r.bid.overtimeH)} (+${h(r.bid.overtimePenaltyH)})` : r.bid ? "0" : ""}</TableCell>
      <TableCell className="text-right font-mono tabular-nums" title="Cross-district penalty + contractor premium + named-crew bonus">
        {r.bid ? (other ? `${other > 0 ? "+" : ""}${h(other)}` : "0") : ""}
      </TableCell>
      <TableCell className="text-right font-mono font-medium tabular-nums">{r.bid ? h(r.bid.total) : ""}</TableCell>
      <TableCell className="text-xs whitespace-normal">
        <span className={cn("inline-flex items-center gap-1", won ? "font-medium" : "text-muted-foreground")}>
          {won && <Check className="size-3.5" aria-hidden />}
          {r.outcome === "lost-conflict" && <OctagonAlert className="size-3.5 text-priority" aria-hidden />}
          {OUTCOME[r.outcome]}
        </span>
        {r.whyLost && r.kind !== "decline" && <span className="block text-muted-foreground">{r.whyLost}</span>}
      </TableCell>
    </TableRow>
  );
}

function Round({ t }: { t: TraceRound }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          Week {t.week + 1}, round {t.round}
        </span>{" "}
        · {fmtDay(t.date)} · announced at once to {t.candidates.join(", ")}
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table className="text-sm">
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 text-xs">Crew</TableHead>
              <TableHead className="h-8 text-xs">Response</TableHead>
              <TableHead className="h-8 text-xs">Reason</TableHead>
              <TableHead className="h-8 text-right text-xs">Travel h</TableHead>
              <TableHead className="h-8 text-right text-xs">Hours × speed</TableHead>
              <TableHead className="h-8 text-right text-xs">Overtime h</TableHead>
              <TableHead className="h-8 text-right text-xs">Other</TableHead>
              <TableHead className="h-8 text-right text-xs">Bid</TableHead>
              <TableHead className="h-8 text-xs">Outcome</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.responses.map((r) => (
              <Response key={r.crew} r={r} />
            ))}
          </TableBody>
        </Table>
      </div>
      {t.winner && (
        <p className="flex items-center gap-1.5 text-xs">
          <Check className="size-3.5 text-muted-foreground" aria-hidden />
          Delegated to <span className="font-mono">{t.winner}</span>, {t.hoursAwarded} crew-hours booked this week.
        </p>
      )}
      {t.repair && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs">
          <Wrench className="size-3.5 text-muted-foreground" aria-hidden />
          Repair: {t.repair.text}
          {t.repair.path && (
            <span className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-muted-foreground">
              {t.repair.path.from} <ArrowRight className="size-3" aria-hidden /> {t.repair.path.to}
            </span>
          )}
        </p>
      )}
    </div>
  );
}

export function TraceTable({ detail, maxRounds = 12 }: { detail: JobDetail; maxRounds?: number }) {
  const rounds = detail.trace;
  const shown = rounds.length > maxRounds ? [...rounds.slice(0, 2), ...rounds.slice(-(maxRounds - 2))] : rounds;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Decided by: <span className="font-medium">{DECIDING_LABEL[detail.decidedBy]}</span>
        {detail.paths.length > 0 && (
          <span className="text-muted-foreground"> · path {detail.paths.map((p) => `${p.from} → ${p.to}`).join(", then ")}</span>
        )}
      </p>
      {rounds.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Never announced to a crew: {detail.whyNot[detail.whyNot.length - 1] ?? "higher-scoring work filled each week's hours budget."}
        </p>
      )}
      {shown.map((t, i) => (
        <div key={`${t.week}-${t.round}-${i}`} className="flex flex-col gap-1">
          {rounds.length > maxRounds && i === 2 && (
            <p className="text-xs text-muted-foreground">{rounds.length - maxRounds} more rounds not shown.</p>
          )}
          <Round t={t} />
        </div>
      ))}
      {detail.binding.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">Limits that shaped it</span>
          <ul className="list-disc pl-5 text-xs text-muted-foreground">
            {detail.binding.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Bid = travel + estimated hours × the crew&apos;s speed factor + half of any overtime + 2 h outside the home district + 25% contractor premium − 1 h for the crew named on the work order. Lowest bid wins; crew ranking breaks ties. Speed factors come from Simulated work orders; penalties are Assumed.
      </p>
    </div>
  );
}
