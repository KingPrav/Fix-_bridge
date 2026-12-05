"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";

const config = {
  importance: { label: "Decision tree importance", color: "var(--chart-1)" },
} satisfies ChartConfig;

export interface ImportanceRow {
  label: string;
  importance: number; // 0..1
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function NameTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  const v = payload?.value ?? "";
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fontSize={12} className="fill-muted-foreground">
      {v.length > 30 ? `${v.slice(0, 29)}…` : v}
    </text>
  );
}

function ImportanceTooltip({ active, payload }: { active?: boolean; payload?: { payload?: ImportanceRow }[] }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="grid gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-sm">
      <span className="font-medium">{row.label}</span>
      <span className="flex justify-between gap-4">
        <span className="text-muted-foreground">Share of the tree&apos;s impurity reduction</span>
        <span className="font-mono tabular-nums">{pct(row.importance)}</span>
      </span>
    </div>
  );
}

/** Single series, so no legend: the card title names it. */
export function ImportanceChart({ rows }: { rows: ImportanceRow[] }) {
  const height = rows.length * 28 + 32;
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barCategoryGap={6}>
        <CartesianGrid horizontal={false} stroke="var(--border)" />
        <XAxis
          type="number"
          domain={[0, "dataMax"]}
          tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
          tickLine={false}
          axisLine={false}
          className="font-mono text-xs"
        />
        <YAxis
          type="category"
          dataKey="label"
          width={200}
          tickLine={false}
          axisLine={false}
          interval={0}
          tick={<NameTick />}
        />
        <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ImportanceTooltip />} />
        <Bar dataKey="importance" fill="var(--color-importance)" radius={[0, 4, 4, 0]} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  );
}
