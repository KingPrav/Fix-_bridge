"use client";

import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import type { HourFlow } from "@/lib/traffic/types";

// v/c is measured on the busier direction, so the bars and the capacity line are that
// direction's (falling back to both-direction totals for older payloads). Diverted traffic
// is both directions, drawn as a line in the lighter step of the same hue.
const config = {
  demand: { label: "Demand, busier direction", theme: { light: "#1f4f8f", dark: "#2f6cc0" } },
  divertedVph: { label: "Diverted to detour (both directions)", theme: { light: "#4b8ee0", dark: "#6a9be0" } },
  capacity: { label: "Capacity with work zone, busier direction", color: "var(--foreground)" },
} satisfies ChartConfig;

const tick = { fontFamily: "var(--font-mono)", fontSize: 12 };
export const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** Runs of consecutive hours where demand exceeds capacity. */
function overRuns(hours: HourFlow[]) {
  const runs: [number, number][] = [];
  for (const h of hours) {
    if (h.vc <= 1) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === h.hour - 1) last[1] = h.hour;
    else runs.push([h.hour, h.hour]);
  }
  return runs;
}

export function ThresholdChart({ hours, hour }: { hours: HourFlow[]; hour: number }) {
  const runs = overRuns(hours);
  const data = hours.map((h) => ({
    ...h,
    label: hh(h.hour),
    demand: h.critDemandVph ?? h.demandVph,
    capacity: h.critCapacityVph ?? h.capacityVph,
  }));
  return (
    <div className="flex flex-col gap-2">
      <ChartContainer config={config} className="aspect-auto h-44 w-full">
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -8 }} barCategoryGap={1}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          {runs.map(([a, b]) => (
            <ReferenceArea
              key={a}
              x1={hh(a)}
              x2={hh(b)}
              fill="var(--priority)"
              fillOpacity={0.14}
              stroke="none"
              ifOverflow="extendDomain"
            />
          ))}
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={tick} interval={5} tickMargin={6} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={tick}
            width={44}
            tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : String(v))}
          />
          <ChartTooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={
              <ChartTooltipContent
                className="font-sans tabular-nums"
                labelFormatter={(l) => `${l} · veh/h`}
                formatter={(value, name, item) => {
                  const key = name as keyof typeof config;
                  const row = item.payload as HourFlow;
                  return (
                    <div className="flex w-full items-center justify-between gap-3">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <span className="size-2 rounded-[2px]" style={{ background: `var(--color-${key})` }} aria-hidden />
                        {config[key]?.label}
                      </span>
                      <span className="font-mono">
                        {Number(value).toLocaleString()}
                        {key === "capacity" && <span className="text-muted-foreground"> · v/c {row.vc.toFixed(2)}</span>}
                      </span>
                    </div>
                  );
                }}
              />
            }
          />
          <Bar dataKey="demand" fill="var(--color-demand)" radius={[2, 2, 0, 0]} isAnimationActive={false} stroke="var(--card)" strokeWidth={1} />
          <Line
            dataKey="divertedVph"
            type="monotone"
            stroke="var(--color-divertedVph)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="capacity"
            type="stepAfter"
            stroke="var(--color-capacity)"
            strokeWidth={2}
            strokeDasharray="5 3"
            dot={false}
            isAnimationActive={false}
          />
          <ReferenceLine x={hh(hour)} stroke="var(--foreground)" strokeWidth={1} />
        </ComposedChart>
      </ChartContainer>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px] bg-[#1f4f8f] dark:bg-[#2f6cc0]" aria-hidden />
          Demand, busier direction
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-0.5 w-3.5 bg-[#4b8ee0] dark:bg-[#6a9be0]" aria-hidden />
          Diverted (both directions)
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="14" height="4" aria-hidden className="text-foreground">
            <line x1="0" y1="2" x2="14" y2="2" stroke="currentColor" strokeWidth="2" strokeDasharray="5 3" />
          </svg>
          Capacity
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px] bg-priority/25" aria-hidden />
          Over capacity
        </li>
      </ul>
    </div>
  );
}
