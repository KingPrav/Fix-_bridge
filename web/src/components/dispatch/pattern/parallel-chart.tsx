"use client";

import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { CONFLICT_LABEL, type ConflictRule, type DecisionPattern } from "@/lib/workflows/dispatch-types";
import { fmt, fmt1 } from "./summary";

const config = {
  active: { label: "Crews working or travelling (Simulated)", color: "var(--chart-1)" },
} satisfies ChartConfig;

const tick = { fontFamily: "var(--font-mono)", fontSize: 12 };

interface Row {
  day: number;
  date: string;
  active: number;
  working: number;
  travelling: number;
  idle: number;
  blocked: number;
  contention: number;
  rules: ConflictRule[];
}

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function buildParallelRows(p: DecisionPattern): Row[] {
  const byDay = new Map<number, ConflictRule[]>();
  for (const e of p.contention.events) {
    const list = byDay.get(e.day) ?? [];
    list.push(e.rule);
    byDay.set(e.day, list);
  }
  return p.parallel.days.map((d) => {
    const rules = byDay.get(d.day) ?? [];
    return {
      day: d.day,
      date: d.date,
      active: d.working + d.travelling,
      working: d.working,
      travelling: d.travelling,
      idle: d.idle,
      blocked: d.blocked,
      contention: rules.length,
      rules,
    };
  });
}

function DayTooltip({ active, payload }: { active?: boolean; payload?: { payload?: Row }[] }) {
  const r = payload?.[0]?.payload;
  if (!active || !r) return null;
  const line = (label: string, v: number) => (
    <span className="flex justify-between gap-6">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono tabular-nums">{fmt(v)}</span>
    </span>
  );
  const counts = new Map<ConflictRule, number>();
  for (const rule of r.rules) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  return (
    <div className="grid min-w-52 gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span className="font-medium">{shortDate(r.date)} (Simulated)</span>
      {line("Working", r.working)}
      {line("Travelling", r.travelling)}
      {line("Idle", r.idle)}
      {line("Blocked", r.blocked)}
      {r.contention > 0 && (
        <span className="mt-1 grid gap-0.5 border-t pt-1">
          <span className="font-medium">
            {fmt(r.contention)} contention {r.contention === 1 ? "event" : "events"}
          </span>
          {[...counts].map(([rule, n]) => (
            <span key={rule} className="text-muted-foreground">
              {CONFLICT_LABEL[rule]}: <span className="font-mono tabular-nums text-foreground">{n}</span>
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

export function ParallelChart({ pattern }: { pattern: DecisionPattern }) {
  const rows = buildParallelRows(pattern);
  const crews = pattern.matrix.crews.length;
  const mean = pattern.parallel.meanActive;
  const marked = rows.filter((r) => r.contention > 0);

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-[var(--chart-1)]" aria-hidden />
          Crews working or travelling (Simulated)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-priority" aria-hidden />
          Day with contention events
        </span>
      </div>
      <ChartContainer config={config} className="aspect-auto h-48 w-full">
        <AreaChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tickFormatter={shortDate}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={32}
            tick={tick}
          />
          <YAxis
            domain={[0, Math.max(crews, 1)]}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            width={40}
            tick={tick}
          />
          <ReferenceLine
            y={mean}
            stroke="var(--chart-4)"
            label={{
              value: `Average ${fmt1(mean)}`,
              position: "insideTopRight",
              fill: "var(--muted-foreground)",
              fontSize: 12,
            }}
          />
          <ChartTooltip cursor={{ stroke: "var(--chart-4)" }} content={<DayTooltip />} />
          <Area
            dataKey="active"
            type="stepAfter"
            stroke="var(--color-active)"
            strokeWidth={2}
            strokeDasharray="2 2"
            fill="var(--color-active)"
            fillOpacity={0.1}
            isAnimationActive={false}
          />
          {marked.map((r) => (
            <ReferenceDot
              key={r.day}
              x={r.date}
              y={r.active}
              r={4}
              fill="var(--priority)"
              stroke="var(--card)"
              strokeWidth={2}
              ifOverflow="extendDomain"
            />
          ))}
        </AreaChart>
      </ChartContainer>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Daily numbers as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-md border">
          <table className="w-full text-xs">
            <caption className="sr-only">Crews per state per work day (Simulated)</caption>
            <thead className="sticky top-0 bg-card">
              <tr className="text-muted-foreground">
                <th scope="col" className="px-2 py-1 text-left font-medium">Date</th>
                <th scope="col" className="px-2 py-1 text-right font-medium">Working</th>
                <th scope="col" className="px-2 py-1 text-right font-medium">Travelling</th>
                <th scope="col" className="px-2 py-1 text-right font-medium">Idle</th>
                <th scope="col" className="px-2 py-1 text-right font-medium">Blocked</th>
                <th scope="col" className="px-2 py-1 text-right font-medium">Contention</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.day} className="border-t">
                  <td className="px-2 py-1">{r.date}</td>
                  <td className="px-2 py-1 text-right">{r.working}</td>
                  <td className="px-2 py-1 text-right">{r.travelling}</td>
                  <td className="px-2 py-1 text-right">{r.idle}</td>
                  <td className="px-2 py-1 text-right">{r.blocked}</td>
                  <td className="px-2 py-1 text-right">{r.contention || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
