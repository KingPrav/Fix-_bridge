import { FlaskConical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DECIDING_LABEL,
  DECLINE_LABEL,
  DECLINE_ORDER,
  type DecidingRule,
  type DecisionPattern as Pattern,
} from "@/lib/workflows/dispatch-types";
import { MatrixTable } from "./matrix-table";
import { ParallelChart } from "./parallel-chart";
import { RankedBars, type RankedRow } from "./ranked-bars";
import { diff, fmt, fmt1, summarise } from "./summary";

/** Rules that pick between bids; everything else is a limit, decline or conflict (orange). */
const AWARD_RULES = new Set<DecidingRule>(["lowest-bid", "only-bid", "split"]);
/** Path destinations where the job left this quarter's crews (orange). */
const LEFT_QUARTER = /april|unassigned|defer|capital|not done/i;

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="grid content-start gap-2">
      <div className="grid gap-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, delta }: { label: string; value: string; delta: string | null }) {
  return (
    <div className="grid gap-0.5 rounded-md border px-3 py-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="font-mono text-2xl font-medium">{value}</span>
        {delta && <span className="font-mono text-xs tabular-nums text-muted-foreground">{delta} vs default</span>}
      </span>
    </div>
  );
}

export function DecisionPattern({ pattern, baseline }: { pattern: Pattern; baseline?: Pattern }) {
  const s = pattern.summary;
  const b = baseline?.summary;
  const lines = summarise(pattern, baseline);
  const crews = pattern.matrix.crews.length;

  const baseDecided = baseline ? new Map(baseline.decidedBy.map((r) => [r.rule, r.jobs])) : null;
  const decided: RankedRow[] = pattern.decidedBy
    .filter((r) => r.jobs > 0)
    .map((r) => ({
      key: r.rule,
      label: DECIDING_LABEL[r.rule],
      value: r.jobs,
      base: baseDecided ? (baseDecided.get(r.rule) ?? 0) : undefined,
      accent: !AWARD_RULES.has(r.rule),
    }));

  const declines: RankedRow[] = DECLINE_ORDER.map((r) => ({
    key: r,
    label: DECLINE_LABEL[r],
    value: pattern.declines[r],
    base: baseline?.declines[r],
    accent: false,
  }))
    .filter((r) => r.value > 0)
    .sort((x, y) => y.value - x.value)
    .map((r, i) => ({ ...r, accent: i === 0 }));

  const pathKey = (p: { from: string; to: string }) => `${p.from} → ${p.to}`;
  const basePaths = baseline ? new Map(baseline.paths.map((p) => [pathKey(p), p.count])) : null;
  const paths: RankedRow[] = [...pattern.paths]
    .filter((p) => p.count > 0)
    .sort((x, y) => y.count - x.count)
    .map((p) => ({
      key: pathKey(p),
      label: pathKey(p),
      value: p.count,
      base: basePaths ? (basePaths.get(pathKey(p)) ?? 0) : undefined,
      accent: LEFT_QUARTER.test(p.to),
    }));

  return (
    <Card className="gap-4">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-sm font-semibold">Decision pattern</CardTitle>
          <Badge variant="outline" className="rounded-sm">
            <FlaskConical strokeWidth={1.75} aria-hidden />
            Simulated
          </Badge>
        </div>
        <CardDescription className="text-xs">
          How the crews and the decision layer split the quarter&apos;s jobs in this run.
          {baseline && " Grey signed numbers are the change from the default run."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <Section title="In short">
          <ul className="grid gap-1 text-sm">
            {lines.map((l) => (
              <li key={l.key} className="flex flex-wrap items-baseline gap-x-2">
                <span>{l.text}</span>
                {l.delta && <span className="font-mono text-xs tabular-nums text-muted-foreground">({l.delta} vs default)</span>}
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Stat label="Jobs with a crew" value={fmt(s.jobsDelegated)} delta={diff(s.jobsDelegated, b?.jobsDelegated)} />
            <Stat label="Jobs finished" value={fmt(s.jobsDone)} delta={diff(s.jobsDone, b?.jobsDone)} />
            <Stat
              label={`Crews working, average day (of ${crews})`}
              value={fmt1(s.meanActive)}
              delta={diff(s.meanActive, b?.meanActive, 1)}
            />
            <Stat label="Idle crew-days" value={fmt(s.idleCrewDays)} delta={diff(s.idleCrewDays, b?.idleCrewDays)} />
            <Stat label="Contention events" value={fmt(s.contentionEvents)} delta={diff(s.contentionEvents, b?.contentionEvents)} />
          </div>
        </Section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section
            title="What settled each job"
            note="Jobs by the rule that decided who got them. Orange: a limit, decline or conflict decided it rather than a bid."
          >
            <RankedBars rows={decided} unit="Jobs" />
          </Section>
          <Section
            title="Why crews declined"
            note="Every decline across all rounds, by the first rule that failed. The most common reason is in orange."
          >
            <RankedBars rows={declines} unit="Declines" />
          </Section>
        </div>

        <Section
          title="Where declined jobs went"
          note="Jobs that took each delegation path at least once. Orange: the job left this quarter's crews."
        >
          <RankedBars rows={paths} unit="Jobs" labelWidth={320} />
        </Section>

        <Section title="Crew by work type" note="Offers each crew won or declined. Hover or focus a cell for the full breakdown.">
          <MatrixTable pattern={pattern} baseline={baseline} />
        </Section>

        <Section
          title="Crews at work at the same time"
          note={`Crews working or travelling to a site each work day. Peak ${fmt(pattern.parallel.peakActive)} of ${crews}; ${fmt(pattern.parallel.idleCrewDays)} idle crew-days; ${fmt(pattern.contention.total)} contention events.`}
        >
          <ParallelChart pattern={pattern} />
        </Section>
      </CardContent>
    </Card>
  );
}
