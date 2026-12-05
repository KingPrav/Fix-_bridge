"use client";

import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { diff, fmt } from "./summary";

export interface RankedRow {
  key: string;
  label: string;
  value: number;
  /** Same row in the baseline run (0 when absent there). Undefined = no baseline. */
  base?: number;
  /** Orange: a limit, decline or conflict. Neutral otherwise. */
  accent: boolean;
}

const config = {
  value: { label: "Jobs", color: "var(--chart-3)" },
} satisfies ChartConfig;

const ROW = 28;
const MAX_LABEL = 38;

function NameTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  const v = payload?.value ?? "";
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fontSize={12} className="fill-foreground">
      <title>{v}</title>
      {v.length > MAX_LABEL ? `${v.slice(0, MAX_LABEL - 1)}…` : v}
    </text>
  );
}

function RowTooltip({
  active,
  payload,
  unit,
}: {
  active?: boolean;
  payload?: { payload?: RankedRow }[];
  unit: string;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const d = diff(row.value, row.base);
  return (
    <div className="grid gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span className="font-medium">{row.label}</span>
      <span className="flex items-baseline justify-between gap-4">
        <span className="text-muted-foreground">{unit}</span>
        <span className="font-mono tabular-nums">
          {fmt(row.value)}
          {d && <span className="ml-1.5 text-muted-foreground">{d} vs default</span>}
        </span>
      </span>
      <span className="text-muted-foreground">Simulated</span>
    </div>
  );
}

/** Ranked horizontal bars, every bar labelled at its tip (so no value axis). */
export function RankedBars({
  rows,
  unit,
  labelWidth = 240,
}: {
  rows: RankedRow[];
  unit: string;
  labelWidth?: number;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing recorded in this run.</p>;
  }
  const height = rows.length * ROW + 8;
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 88, bottom: 4, left: 0 }} barCategoryGap={4}>
        <XAxis type="number" hide domain={[0, "dataMax"]} />
        <YAxis
          type="category"
          dataKey="label"
          width={labelWidth}
          tickLine={false}
          axisLine={false}
          interval={0}
          tick={<NameTick />}
        />
        <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<RowTooltip unit={unit} />} />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
          {rows.map((r) => (
            <Cell key={r.key} fill={r.accent ? "var(--priority)" : "var(--chart-3)"} />
          ))}
          <LabelList
            dataKey="key"
            content={(props) => {
              // Look the row up by its key, not by index: Recharts can hand stale
              // indices to labels when the number of rows changes between renders.
              const { x, y, width, height: h, value } = props as {
                x?: number;
                y?: number;
                width?: number;
                height?: number;
                value?: string | number;
              };
              const r = byKey.get(String(value));
              if (x == null || y == null || !r) return null;
              const d = diff(r.value, r.base);
              return (
                <text
                  x={Number(x) + Number(width ?? 0) + 6}
                  y={Number(y) + Number(h ?? 0) / 2}
                  dominantBaseline="middle"
                  fontSize={12}
                  className="font-mono tabular-nums"
                >
                  <tspan className="fill-foreground">{fmt(r.value)}</tspan>
                  {d && <tspan className="fill-muted-foreground" dx={6}>{d}</tspan>}
                </text>
              );
            }}
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
