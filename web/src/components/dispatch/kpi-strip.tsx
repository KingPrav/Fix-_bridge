import type { Kpis } from "@/lib/sim/types";
import { cn } from "@/lib/utils";
import { Tag } from "./tags";

export const usd = (v: number) =>
  v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`;

interface Tile {
  label: string;
  value: string;
  sub: string;
  delta?: number;
  deltaText?: string;
  better: "up" | "down";
  tag?: string;
}

/** Run KPIs (Simulated). With a baseline, each tile shows the change; orange marks a change for the worse. */
export function KpiStrip({ kpis, baseline }: { kpis: Kpis; baseline: Kpis | null }) {
  const d = (f: (k: Kpis) => number) => (baseline ? f(kpis) - f(baseline) : undefined);
  const pct = Math.round((kpis.hoursUsed / Math.max(1, kpis.hoursAvailable)) * 100);
  const tiles: Tile[] = [
    { label: "Jobs done", value: `${kpis.jobsDone}`, sub: `of ${kpis.jobsTotal} crew jobs`, delta: d((k) => k.jobsDone), better: "up" },
    {
      label: "Delegated to a crew",
      value: `${kpis.delegated}`,
      sub: `${kpis.jobsToApril} to April, ${kpis.jobsDeferred} deferred`,
      delta: d((k) => k.delegated),
      better: "up",
    },
    {
      label: "Crew hours used",
      value: `${pct}%`,
      sub: `${Math.round(kpis.hoursUsed).toLocaleString("en-US")} of ${Math.round(kpis.hoursAvailable).toLocaleString("en-US")} h`,
      delta: d((k) => Math.round((k.hoursUsed / Math.max(1, k.hoursAvailable)) * 100)),
      deltaText: baseline ? `${Math.abs(pct - Math.round((baseline.hoursUsed / Math.max(1, baseline.hoursAvailable)) * 100))} pts` : undefined,
      better: "up",
    },
    {
      label: "Contention events",
      value: `${kpis.contention}`,
      sub: "bids lost to another job in the same round",
      delta: d((k) => k.contention),
      better: "down",
    },
    {
      label: "Road-user cost",
      value: usd(kpis.userCost),
      sub: "delay from lane closures",
      delta: d((k) => k.userCost),
      deltaText: baseline ? usd(Math.abs(kpis.userCost - baseline.userCost)) : undefined,
      better: "down",
      tag: "Modelled",
    },
    {
      label: "Crew labour",
      value: usd(kpis.labourCost),
      sub: "$95 in-house, $165 contract per crew-hour",
      delta: d((k) => k.labourCost),
      deltaText: baseline ? usd(Math.abs(kpis.labourCost - baseline.labourCost)) : undefined,
      better: "down",
      tag: "Assumed",
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3 xl:grid-cols-6">
      {tiles.map((t) => (
        <div key={t.label} className="flex flex-col gap-0.5 bg-card px-3 py-2.5">
          <dt className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
            {t.label}
            {t.tag && <Tag>{t.tag}</Tag>}
          </dt>
          <dd className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-medium tabular-nums">{t.value}</span>
            {t.delta != null && Math.round(t.delta) !== 0 && (
              <span
                className={cn(
                  "font-mono text-xs tabular-nums",
                  t.delta > 0 === (t.better === "up") ? "text-muted-foreground" : "font-medium text-priority",
                )}
              >
                {t.delta > 0 ? "+" : "−"}
                {t.deltaText ?? Math.abs(Math.round(t.delta)).toLocaleString("en-US")}
              </span>
            )}
          </dd>
          <dd className="text-xs text-muted-foreground">{t.sub}</dd>
        </div>
      ))}
    </dl>
  );
}
