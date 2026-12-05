"use client";

import { CartesianGrid, LabelList, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { RatingPoint } from "@/lib/types";

const ratingConfig = {
  deck: { label: "Deck", color: "var(--chart-1)" },
  superstructure: { label: "Superstructure", color: "var(--chart-2)" },
  substructure: { label: "Substructure", color: "var(--chart-3)" },
} satisfies ChartConfig;

type Key = keyof typeof ratingConfig;
const SERIES: { key: Key; short: string; dash?: string }[] = [
  { key: "deck", short: "Deck" },
  { key: "superstructure", short: "Super" },
  { key: "substructure", short: "Sub", dash: "4 3" },
];

const tick = { fontFamily: "var(--font-mono)", fontSize: 12 };

export function RatingHistoryChart({ history }: { history: RatingPoint[] }) {
  const data = [...history].sort((a, b) => a.year - b.year);
  const lastIndex: Record<Key, number> = { deck: -1, superstructure: -1, substructure: -1 };
  data.forEach((p, i) => {
    for (const s of SERIES) if (p[s.key] != null) lastIndex[s.key] = i;
  });

  return (
    <ChartContainer config={ratingConfig} className="aspect-auto h-64 w-full">
      <LineChart data={data} margin={{ top: 8, right: 48, bottom: 0, left: -16 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="year"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tick={tick}
        />
        <YAxis
          domain={[0, 9]}
          ticks={[0, 4, 6, 9]}
          tickLine={false}
          axisLine={false}
          width={40}
          tick={tick}
        />
        <ReferenceLine
          y={4}
          stroke="var(--chart-4)"
          strokeDasharray="2 2"
          label={{
            value: "Poor at 4 or below",
            position: "insideBottomLeft",
            fill: "var(--muted-foreground)",
            fontSize: 12,
          }}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => `NBI ${payload?.[0]?.payload?.year ?? ""}`}
              className="tabular-nums"
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        {SERIES.map((s) => (
          <Line
            key={s.key}
            dataKey={s.key}
            type="stepAfter"
            stroke={`var(--color-${s.key})`}
            strokeWidth={2}
            strokeDasharray={s.dash}
            connectNulls={false}
            isAnimationActive={false}
            dot={(props: { cx?: number; cy?: number; index?: number }) =>
              props.index === lastIndex[s.key] && props.cx != null && props.cy != null ? (
                <circle
                  key={`${s.key}-dot`}
                  cx={props.cx}
                  cy={props.cy}
                  r={3}
                  fill={`var(--color-${s.key})`}
                />
              ) : (
                <g key={`${s.key}-${props.index}`} />
              )
            }
            activeDot={{ r: 4 }}
          >
            <LabelList
              dataKey={s.key}
              content={(props) => {
                const { x, y, index } = props as { x?: number; y?: number; index?: number };
                if (index !== lastIndex[s.key] || x == null || y == null) return null;
                const offset = s.key === "deck" ? -6 : s.key === "substructure" ? 10 : 2;
                return (
                  <text
                    x={Number(x) + 6}
                    y={Number(y) + offset}
                    fontSize={12}
                    fill={`var(--color-${s.key})`}
                    dominantBaseline="middle"
                  >
                    {s.short}
                  </text>
                );
              }}
            />
          </Line>
        ))}
      </LineChart>
    </ChartContainer>
  );
}
