"use client";

import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ConditionBadge } from "@/components/condition-badge";
import { Term } from "@/components/term";
import type { BridgeGeometry, ClosureType, HourFlow, WorkZoneScenario } from "@/lib/traffic/types";
import type { BridgeDims } from "./bridge-model";
import { CLOSURES, DAYS, type DayType } from "./options";
import { ThresholdChart, hh } from "./threshold-chart";
import { SourceTag, VerdictBadge, verdictText } from "./tags";
import type { SceneStatus, ScenePalette } from "./work-zone-scene";
import { SPEED_BINS } from "./traffic";

export type { DayType } from "./options";

const n0 = (v: number) => Math.round(v).toLocaleString("en-US");

function Row({ label, value, tag }: { label: React.ReactNode; value: React.ReactNode; tag?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex items-baseline gap-1.5 text-right font-mono text-sm tabular-nums">
        {value}
        {tag && <SourceTag tag={tag} />}
      </dd>
    </div>
  );
}

export function ScenarioPanel(props: {
  closure: ClosureType;
  day: DayType;
  hour: number;
  playing: boolean;
  animate: boolean;
  flow: HourFlow | null;
  lanesOpen: number | null;
  lanesTotal: number | null;
  onClosure: (c: ClosureType) => void;
  onDay: (d: DayType) => void;
  onHour: (h: number) => void;
  onPlaying: (p: boolean) => void;
  onAnimate: (a: boolean) => void;
}) {
  const { closure, day, hour, playing, flow } = props;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span id="closure-label" className="text-xs font-medium text-muted-foreground">
          Closure
        </span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={closure}
          onValueChange={(v) => v && props.onClosure(v as ClosureType)}
          aria-labelledby="closure-label"
          className="grid w-full grid-cols-5"
        >
          {CLOSURES.map((c) => (
            <ToggleGroupItem key={c.value} value={c.value} className="px-1 text-xs" title={c.hint}>
              {c.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">
          {CLOSURES.find((c) => c.value === closure)?.hint}
          {props.lanesTotal != null && props.lanesOpen != null && (
            <>
              {" · "}
              <span className="font-mono tabular-nums">
                {props.lanesOpen} of {props.lanesTotal}
              </span>{" "}
              lanes open
            </>
          )}
        </p>
      </div>

      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="day-select" className="text-xs font-medium text-muted-foreground">
            Day
          </Label>
          <Select value={day} onValueChange={(v) => props.onDay(v as DayType)}>
            <SelectTrigger id="day-select" size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DAYS.map((d) => (
                <SelectItem key={d.value} value={d.value}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2 pb-1.5">
          <Switch id="animate" checked={props.animate} onCheckedChange={props.onAnimate} />
          <Label htmlFor="animate" className="text-xs">
            Move vehicles
          </Label>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <span id="hour-label" className="text-xs font-medium text-muted-foreground">
            Hour
          </span>
          <span className="font-mono text-2xl font-medium tabular-nums" aria-live="polite">
            {hh(hour)}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="size-8 shrink-0"
            onClick={() => props.onPlaying(!playing)}
            aria-label={playing ? "Pause the day" : "Play through the day"}
          >
            {playing ? <Pause className="size-4" strokeWidth={1.75} /> : <Play className="size-4" strokeWidth={1.75} />}
          </Button>
          <Slider
            value={[hour]}
            min={0}
            max={23}
            step={1}
            onValueChange={([v]) => props.onHour(v)}
            aria-labelledby="hour-label"
            aria-valuetext={hh(hour)}
          />
        </div>
      </div>

      {flow && (
        <dl className="divide-y border-t">
          <Row label="Demand, both directions" value={`${n0(flow.demandVph)} veh/h`} tag="Modelled" />
          <Row label="Capacity with work zone, both directions" value={`${n0(flow.capacityVph)} veh/h`} tag="Modelled" />
          <Row label="Served on bridge" value={`${n0(flow.servedVph)} veh/h`} />
          <Row label="Diverted to detour" value={`${n0(flow.divertedVph)} veh/h`} />
          <Row label="v/c, busier direction" value={flow.vc.toFixed(2)} />
          <Row label="Queue at end of hour" value={`${n0(flow.queueVeh)} veh`} />
          <Row label="Delay per vehicle" value={`${flow.delayMinPerVeh.toFixed(1)} min`} />
        </dl>
      )}
    </div>
  );
}

function Kpi({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md border bg-background/60 p-2.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono text-xl font-medium tabular-nums">
        {value}
        {unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span>}
      </span>
      {sub && <span className="font-mono text-xs text-muted-foreground tabular-nums">{sub}</span>}
    </div>
  );
}

export function ThresholdPanel({ s, hour }: { s: WorkZoneScenario; hour: number }) {
  const t = s.threshold;
  const v = verdictText(t.verdict);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <VerdictBadge verdict={t.verdict} />
        <span className="text-right text-xs text-muted-foreground">
          {v.note} · peak at <span className="font-mono tabular-nums">{hh(t.peakHour)}</span>
        </span>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">Demand vs capacity, 24 hours</span>
        <SourceTag tag="Modelled" />
      </div>
      <ThresholdChart hours={s.hours} hour={hour} />
      <div className="grid grid-cols-2 gap-2">
        <Kpi label="Peak v/c" value={t.peakVc.toFixed(2)} sub={`${t.hoursOverCapacity} h over capacity`} />
        <Kpi label="Max queue" value={n0(t.maxQueueVeh)} unit="veh" sub={`${t.maxQueueKm.toFixed(2)} km`} />
        <Kpi label="Detour adds" value={t.detourAddedMin.toFixed(1)} unit="min" sub={t.divertedPerDay != null ? `${n0(t.divertedPerDay)} veh/day diverted` : undefined} />
        <Kpi label="Road-user cost" value={`$${n0(t.roadUserCostPerDay)}`} unit="/ day" sub="FHWA method" />
      </div>
      {t.notes.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Show the hourly table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-md border">
          <table className="w-full font-mono tabular-nums">
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th className="px-2 py-1 text-left font-medium">Hour</th>
                <th className="px-2 py-1 text-right font-medium">Demand</th>
                <th className="px-2 py-1 text-right font-medium">Capacity</th>
                <th className="px-2 py-1 text-right font-medium">Diverted</th>
                <th className="px-2 py-1 text-right font-medium" title="Busier direction">v/c (busier dir.)</th>
              </tr>
            </thead>
            <tbody>
              {s.hours.map((h) => (
                <tr key={h.hour} className={h.hour === hour ? "bg-accent" : undefined}>
                  <td className="px-2 py-0.5">{hh(h.hour)}</td>
                  <td className="px-2 py-0.5 text-right">{n0(h.demandVph)}</td>
                  <td className="px-2 py-0.5 text-right">{n0(h.capacityVph)}</td>
                  <td className="px-2 py-0.5 text-right">{n0(h.divertedVph)}</td>
                  <td className="px-2 py-0.5 text-right">{h.vc.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

const m = (v: number | null, d = 1) => (v == null ? "Not coded" : `${v.toFixed(d)} m`);

export function BridgePanel({ b, dims, status }: { b: BridgeGeometry; dims: BridgeDims | null; status: SceneStatus | null }) {
  const road =
    status?.road === "api"
      ? "TomTom route"
      : status?.road === "osm"
        ? `OpenStreetMap road (${status.roadClass ?? "road"})`
        : status?.road === "none"
          ? "Not found near the NBI point"
          : "Looking up";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {b.condition && <ConditionBadge condition={b.condition} />}
        <span className="text-xs text-muted-foreground">
          Lowest rating <span className="font-mono tabular-nums">{b.lowestRating ?? "n/a"}</span> (
          <Term k="Item 58">58</Term>/<Term k="Item 59">59</Term>/<Term k="Item 60">60</Term>)
        </span>
      </div>
      <dl className="divide-y border-t">
        <Row label={<>Structure number (<Term k="NBI">NBI</Term> 8)</>} value={b.id} />
        <Row label="Type (Items 43A/43B)" value={<span className="font-sans">{b.structureKind} · {b.structureType}</span>} />
        <Row label="Length (Item 49)" value={m(b.lengthM)} />
        <Row label="Spans (Items 45/46)" value={b.spans} />
        <Row label="Max span (Item 48)" value={m(b.maxSpanM)} />
        <Row label="Deck width (Item 52)" value={m(b.deckWidthM)} />
        <Row label="Roadway width (Item 51)" value={m(b.roadwayWidthM)} />
        <Row label="Skew (Item 34)" value={b.skewDeg == null ? "Not coded" : `${b.skewDeg}°`} />
        <Row label="Lanes on / under (Items 28A/28B)" value={`${b.lanesOn} / ${b.lanesUnder}`} />
        <Row label="Vertical clearance (Items 10/54B)" value={m(b.vertClearanceM, 2)} />
        {b.traffic && (
          <>
            <Row label={<><Term k="ADT" /> (Item 29)</>} value={b.traffic.adt != null ? `${n0(b.traffic.adt)} (${b.traffic.adtYear ?? "n/a"})` : "Not coded"} />
            <Row label="Trucks (Item 109)" value={b.traffic.truckPct != null ? `${b.traffic.truckPct}%` : "Not coded"} />
            <Row label="Direction (Item 102)" value={<span className="font-sans">{b.traffic.trafficDirection === 1 ? "One-way" : b.traffic.trafficDirection === 3 ? "One lane, two-way" : "Two-way"}</span>} />
            <Row label="Class (Item 26)" value={<span className="font-sans">{b.traffic.functionalClassLabel}</span>} />
          </>
        )}
        <Row label="Over water" value={<span className="font-sans">{b.overWater ? "Yes" : "No"}</span>} />
      </dl>
      <div className="flex flex-col gap-1.5 rounded-md border bg-background/60 p-2.5 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">How the 3D model is built</span>
        <p>
          Deck, girders, piers and abutments are generated from the items above. Road alignment: {road}.
          {dims && (
            <>
              {" "}Drawn as <span className="font-mono tabular-nums">{dims.spans.length}</span> span
              {dims.spans.length > 1 ? "s" : ""}, deck top at{" "}
              <span className="font-mono tabular-nums">{dims.H.toFixed(1)} m</span>, approaches graded over{" "}
              <span className="font-mono tabular-nums">{Math.round(dims.ramp)} m</span>.
            </>
          )}
        </p>
        {dims && dims.assumed.length > 0 && (
          <p className="flex flex-wrap items-center gap-1">
            <SourceTag tag="Assumed" /> {dims.assumed.join("; ")}.
          </p>
        )}
      </div>
    </div>
  );
}

export function AssumptionsPanel({ s }: { s: WorkZoneScenario }) {
  return (
    <ul className="flex flex-col divide-y border-t">
      <li className="flex flex-col gap-1 py-2">
        <div className="flex items-start justify-between gap-2">
          <span className="text-sm font-medium">Direction split on two-way roads</span>
          <SourceTag tag="Assumed" />
        </div>
        <span className="text-xs">Served traffic is drawn 50/50 by direction; one-way bridges carry all of it one way.</span>
        <span className="text-xs text-muted-foreground">3D view, for drawing only</span>
      </li>
      {s.assumptions.map((a) => (
        <li key={a.label} className="flex flex-col gap-1 py-2">
          <div className="flex items-start justify-between gap-2">
            <span className="text-sm font-medium">{a.label}</span>
            <SourceTag tag={a.tag ?? "Assumed"} />
          </div>
          <span className="text-xs">{a.value}</span>
          <span className="text-xs text-muted-foreground">{a.source}</span>
        </li>
      ))}
    </ul>
  );
}

const rgb = (c: [number, number, number]) => `rgb(${c.join(",")})`;

export function Legend({
  palette,
  status,
  s,
  liveLabel,
}: {
  palette: ScenePalette;
  status: SceneStatus | null;
  s: WorkZoneScenario | null;
  liveLabel: string | null;
}) {
  const closure = s?.zone.closure ?? "none";
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{liveLabel ? "Vehicle speed" : "Vehicle speed (modelled)"}</span>
        <SourceTag tag={liveLabel ?? "Modelled flow"} />
      </div>
      <ul className="flex flex-col gap-1">
        {SPEED_BINS.map((b) => (
          <li key={b.bin} className="flex items-center gap-2">
            <span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: rgb(palette.speed[b.bin]) }} />
            <span className="text-foreground">{b.label}</span>
            <span className="text-muted-foreground">{b.range}</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-col gap-1 border-t pt-2">
        <li className="flex items-center gap-2">
          <span aria-hidden className="size-2.5 rotate-45 bg-priority" />
          <span className="text-foreground">Work zone</span>
          <span className="text-muted-foreground">cones, barriers, arrow board</span>
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="h-2 w-5 rounded-sm border bg-[rgb(226,229,233)] dark:bg-[rgb(120,126,136)]" />
          <span className="text-foreground">Closed lanes</span>
          <span className="text-muted-foreground">no traffic in the work area</span>
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: rgb(palette.detour) }} />
          <span className="text-foreground">Detour</span>
          <span className="text-muted-foreground">
            {status?.detourKnown
              ? "route from TomTom"
              : `route unknown${s?.threshold && closure !== "none" ? "; length from NBI Item 19" : ""}`}
          </span>
        </li>
      </ul>
      {status && status.drawn.per > 1 && (
        <p className="text-muted-foreground">
          Each drawn vehicle stands for <span className="font-mono tabular-nums">{status.drawn.per}</span>.
        </p>
      )}
    </div>
  );
}
