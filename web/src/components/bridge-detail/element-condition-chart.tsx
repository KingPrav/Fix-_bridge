"use client";

import { Bar, BarChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";
import type { ElementRow } from "@/lib/types";

const csConfig = {
  cs1: { label: "CS1 Good", color: "var(--cs-1)" },
  cs2: { label: "CS2 Fair", color: "var(--cs-2)" },
  cs3: { label: "CS3 Poor", color: "var(--cs-3)" },
  cs4: { label: "CS4 Severe", color: "var(--cs-4)" },
} satisfies ChartConfig;

type CsKey = keyof typeof csConfig;
const KEYS: CsKey[] = ["cs1", "cs2", "cs3", "cs4"];

interface Row {
  label: string;
  name: string;
  elementNo: number;
  total: number;
  qty: Record<CsKey, number>;
  cs1: number;
  cs2: number;
  cs3: number;
  cs4: number;
  bad: number;
  badLabel: string;
}

const fmtPct = (v: number) => (v > 0 && v < 1 ? "<1%" : `${Math.round(v)}%`);

function toRows(elements: ElementRow[]): Row[] {
  return elements
    .map((e) => {
      const total = e.cs1 + e.cs2 + e.cs3 + e.cs4 || e.totalQty || 1;
      const pct = (v: number) => (v / total) * 100;
      const name = e.name || `Element ${e.elementNo}`;
      return {
        label: name.length > 26 ? `${name.slice(0, 25)}…` : name,
        name,
        elementNo: e.elementNo,
        total: e.totalQty,
        qty: { cs1: e.cs1, cs2: e.cs2, cs3: e.cs3, cs4: e.cs4 },
        cs1: pct(e.cs1),
        cs2: pct(e.cs2),
        cs3: pct(e.cs3),
        cs4: pct(e.cs4),
        bad: pct(e.cs3 + e.cs4),
        badLabel: fmtPct(pct(e.cs3 + e.cs4)),
      };
    })
    .sort((a, b) => b.bad - a.bad || b.cs2 - a.cs2);
}

function ElementTooltip({ active, payload }: { active?: boolean; payload?: { payload?: Row }[] }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="grid min-w-48 gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-sm">
      <div className="font-medium">
        {row.name} <span className="font-mono text-muted-foreground">#{row.elementNo}</span>
      </div>
      {KEYS.map((k) => (
        <div key={k} className="flex items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: `var(--color-${k})` }} />
          <span className="text-muted-foreground">{csConfig[k].label}</span>
          <span className="ml-auto font-mono tabular-nums">
            {row.qty[k].toLocaleString("en-US")} ({fmtPct(row[k])})
          </span>
        </div>
      ))}
      <div className="flex justify-between border-t pt-1 text-muted-foreground">
        <span>Total quantity</span>
        <span className="font-mono tabular-nums">{row.total.toLocaleString("en-US")}</span>
      </div>
    </div>
  );
}

// Single-line ticks: Recharts wraps text when it knows the axis width.
function NameTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fontSize={12} className="fill-muted-foreground">
      {payload?.value}
    </text>
  );
}

function ShareTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  return (
    <text x={x} y={y} dy={4} textAnchor="start" fontSize={12} className="fill-foreground font-mono tabular-nums">
      {payload?.value}
    </text>
  );
}

export function ElementConditionChart({ elements }: { elements: ElementRow[] }) {
  const rows = toRows(elements);
  const height = rows.length * 28 + 48;
  return (
    <ChartContainer config={csConfig} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 0, bottom: 0, left: 0 }} barCategoryGap={6}>
        <XAxis type="number" domain={[0, 100]} hide />
        <YAxis
          type="category"
          dataKey="label"
          width={184}
          tickLine={false}
          axisLine={false}
          interval={0}
          tick={<NameTick />}
        />
        <YAxis
          yAxisId="share"
          orientation="right"
          type="category"
          dataKey="badLabel"
          width={40}
          tickLine={false}
          axisLine={false}
          interval={0}
          tick={<ShareTick />}
        />
        <ChartTooltip cursor={false} content={<ElementTooltip />} />
        <ChartLegend content={<ChartLegendContent />} />
        {KEYS.map((k) => (
          <Bar
            key={k}
            dataKey={k}
            stackId="cs"
            fill={`var(--color-${k})`}
            stroke="var(--card)"
            strokeWidth={1}
            radius={0}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}
