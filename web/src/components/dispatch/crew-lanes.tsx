"use client";

import { useEffect, useState } from "react";
import {
  CalendarX,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  CloudRain,
  Hammer,
  Pause,
  Play,
  Snowflake,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { BLOCKED_LABEL, type BlockedBy, type CrewDayState } from "@/lib/workflows/dispatch-types";
import { fmtDay, type DispatchView, type ViewCell } from "@/lib/workflows/view";
import { cn } from "@/lib/utils";
import { Tag } from "./tags";

interface Props {
  view: DispatchView;
  day: number;
  onDay: (d: number | ((prev: number) => number)) => void;
  selected: number | null;
  onSelect: (jobIndex: number) => void;
}

/** Blocked by weather or the winter limit takes the one accent; bookings and holidays stay grey. */
function cellClass(c: ViewCell): string {
  const [state, by] = c;
  if (state === "working") return "bg-foreground/80";
  if (state === "travelling") return "bg-foreground/45";
  if (state === "blocked") return by === "winter" || by === "weather" ? "bg-priority/45" : "bg-muted-foreground/30";
  return "bg-muted";
}

const STATE_LABEL: Record<CrewDayState, string> = {
  working: "Working",
  travelling: "Travelling, then working",
  idle: "Idle: nothing offered or fitting",
  blocked: "Blocked",
};

function StateIcon({ state, by }: { state: CrewDayState; by: BlockedBy | null }) {
  const cls = "size-4 shrink-0 text-muted-foreground";
  if (state === "working") return <Hammer className={cls} strokeWidth={1.75} aria-hidden />;
  if (state === "travelling") return <Truck className={cls} strokeWidth={1.75} aria-hidden />;
  if (state === "idle") return <CircleDashed className={cls} strokeWidth={1.75} aria-hidden />;
  if (by === "winter") return <Snowflake className={cn(cls, "text-priority")} strokeWidth={1.75} aria-hidden />;
  if (by === "weather") return <CloudRain className={cn(cls, "text-priority")} strokeWidth={1.75} aria-hidden />;
  return <CalendarX className={cls} strokeWidth={1.75} aria-hidden />;
}

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduce(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduce;
}

export function CrewLanes({ view, day, onDay, selected, onSelect }: Props) {
  const [playing, setPlaying] = useState(false); // never autoplays
  const reduce = usePrefersReducedMotion();
  const n = view.days.length;
  const running = playing && day < n - 1; // stops by itself at the end of the quarter

  useEffect(() => {
    if (!running) return;
    // Reduced motion: step a week at a time, slowly, instead of a day-by-day sweep.
    const step = reduce ? 5 : 1;
    const t = window.setInterval(() => onDay((p) => Math.min(n - 1, p + step)), reduce ? 1600 : 450);
    return () => window.clearInterval(t);
  }, [running, reduce, onDay, n]);


  const d = view.days[day];
  const selectedJob = selected != null ? view.jobs[selected] : null;
  const row = view.cells[day];
  const counts = { working: 0, travelling: 0, idle: 0, blocked: 0 };
  for (const c of row) counts[c[0]]++;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            if (day >= n - 1) onDay(0);
            setPlaying(!running);
          }}
          aria-pressed={running}
        >
          {running ? <Pause aria-hidden /> : <Play aria-hidden />}
          {running ? "Pause" : "Play the quarter"}
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" onClick={() => onDay(Math.max(0, day - 1))} aria-label="Previous work day">
          <ChevronLeft aria-hidden />
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" onClick={() => onDay(Math.min(n - 1, day + 1))} aria-label="Next work day">
          <ChevronRight aria-hidden />
        </Button>
        <div className="min-w-48 flex-1">
          <Slider min={0} max={n - 1} step={1} value={[day]} onValueChange={([v]) => onDay(v)} aria-label="Day of the quarter" />
        </div>
        <span className="font-mono text-sm tabular-nums" aria-live="polite">
          {fmtDay(d.date)} · week {d.week + 1} · day {day + 1} of {n}
        </span>
      </div>

      <div className="overflow-x-auto">
        <div className="grid min-w-[760px] grid-cols-[11rem_minmax(0,1fr)] gap-x-3 gap-y-1.5" role="grid" aria-label="Crew lanes by work day">
          <div />
          <div className="relative flex h-5 text-xs text-muted-foreground" aria-hidden>
            {view.days.map((x, i) =>
              i % 5 === 0 ? (
                <span key={x.date} className="absolute font-mono tabular-nums" style={{ left: `${(i / n) * 100}%` }}>
                  {fmtDay(x.date).replace(/^\w+, /, "")}
                </span>
              ) : null,
            )}
          </div>
          {view.crews.map((c, ci) => {
            const util = c.available ? Math.round((c.used / c.available) * 100) : 0;
            return (
              <div key={c.id} className="contents" role="row">
                <div className="flex flex-col justify-center" role="rowheader">
                  <span className="flex items-center gap-1.5 font-mono text-sm">
                    {c.id}
                    {c.assumed && <Tag>Assumed</Tag>}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {util}% of {c.available.toLocaleString("en-US")} h used
                  </span>
                </div>
                <div className="relative flex h-9 items-stretch gap-px">
                  {view.cells.map((r, di) => {
                    const cell = r[ci];
                    const isSel = selected != null && cell[2] === selected;
                    const job = cell[2] >= 0 ? view.jobs[cell[2]] : null;
                    const label = `${c.id}, ${fmtDay(view.days[di].date)}: ${
                      cell[0] === "blocked" ? `blocked, ${BLOCKED_LABEL[cell[1]!].toLowerCase()}` : STATE_LABEL[cell[0]].toLowerCase()
                    }${job ? `, ${job.workType} on ${job.bdept}` : ""}`;
                    return (
                      <button
                        key={di}
                        type="button"
                        role="gridcell"
                        title={label}
                        aria-label={label}
                        aria-selected={isSel}
                        onClick={() => {
                          onDay(di);
                          if (cell[2] >= 0) onSelect(cell[2]);
                        }}
                        className={cn(
                          "min-w-0 flex-1 rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          cellClass(cell),
                          di % 5 === 0 && di > 0 && "ml-0.5",
                          isSel && "ring-2 ring-foreground ring-offset-1 ring-offset-card",
                          di === day && "outline-2 outline-offset-1 outline-foreground/60",
                        )}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Legend className="bg-foreground/80" label="Working" />
        <Legend className="bg-foreground/45" label="Travelling (1 h or more), then working" />
        <Legend className="bg-muted" label="Idle" />
        <Legend className="bg-muted-foreground/30" label="Booked or holiday" />
        <Legend className="bg-priority/45" label="Blocked by weather or winter limit" />
      </ul>

      <div className="rounded-lg border">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-3 py-2">
          <h3 className="text-sm font-semibold">Every crew on {fmtDay(d.date)}</h3>
          <span className="text-xs text-muted-foreground tabular-nums">
            {counts.working + counts.travelling} working · {counts.idle} idle · {counts.blocked} blocked
            {d.holiday ? ` · ${d.holiday}` : ""} · weather D1 {d.weather["01"]}, D6 {d.weather["06"]}
          </span>
        </div>
        <ul className="grid gap-px bg-border sm:grid-cols-2">
          {view.crews.map((c, ci) => {
            const [state, by, ji, hours, travel] = row[ci];
            const job = ji >= 0 ? view.jobs[ji] : null;
            return (
              <li key={c.id} className="flex items-start gap-2 bg-card px-3 py-2">
                <StateIcon state={state} by={by} />
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm">
                    <span className="font-mono">{c.id}</span>{" "}
                    <span className={cn(state === "blocked" && (by === "winter" || by === "weather") && "font-medium")}>
                      {state === "blocked" ? `Blocked: ${BLOCKED_LABEL[by!]}` : STATE_LABEL[state]}
                    </span>
                  </span>
                  {job && (
                    <button
                      type="button"
                      onClick={() => onSelect(ji)}
                      className={cn("truncate text-left text-xs text-muted-foreground underline-offset-4 hover:underline", selectedJob?.id === job.id && "text-foreground")}
                    >
                      <span className="font-mono">{job.bdept}</span> {job.town}: {job.workType} ·{" "}
                      <span className="tabular-nums">
                        {hours} h{travel >= 1 ? `, ${travel} h drive` : ""}
                      </span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={cn("inline-block h-3 w-3 rounded-[2px]", className)} aria-hidden />
      {label}
    </li>
  );
}
