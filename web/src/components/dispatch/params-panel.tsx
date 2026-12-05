"use client";

import { Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { SimParams } from "@/lib/sim/types";
import { Tag } from "./tags";

interface Props {
  params: SimParams;
  years: number[];
  running: boolean;
  dirty: boolean;
  isDefault: boolean;
  onChange: (p: SimParams) => void;
  onRun: () => void;
  onReset: () => void;
}

export function ParamsPanel({ params, years, running, dirty, isDefault, onChange, onRun, onReset }: Props) {
  const set = <K extends keyof SimParams>(k: K, v: SimParams[K]) => onChange({ ...params, [k]: v });
  return (
    <form
      className="flex flex-col gap-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        onRun();
      }}
    >
      <Field label="Weather to replay" hint="NOAA storm events from that year, laid on the same dates.">
        <NativeSelect value={String(params.weatherYear)} onChange={(e) => set("weatherYear", Number(e.target.value))} aria-label="Weather replay year" className="w-full">
          {years.map((y) => (
            <NativeSelectOption key={y} value={String(y)}>
              {y}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-xs font-medium text-muted-foreground">How the desk ranks jobs</legend>
        <Weight label="Risk reduced" value={params.wRisk} onChange={(v) => set("wRisk", v)} />
        <Weight label="Agency cost" value={params.wAgency} onChange={(v) => set("wAgency", v)} />
        <Weight label="Road-user cost" value={params.wUser} onChange={(v) => set("wUser", v)} />
      </fieldset>

      <Field label={`Hours kept for preservation: ${Math.round(params.preservationShare * 100)}%`} hint="Practitioners suggest about 30%. Safety work always goes first.">
        <Slider
          min={0}
          max={60}
          step={5}
          value={[Math.round(params.preservationShare * 100)]}
          onValueChange={([v]) => set("preservationShare", v / 100)}
          aria-label="Share of hours for preservation"
        />
      </Field>

      <div className="flex flex-col gap-2.5">
        <Toggle id="winter" label="Enforce in-house winter limit" checked={params.enforceWinter} onChange={(v) => set("enforceWinter", v)} />
        <Toggle id="cross" label="Allow cross-district help" checked={params.crossDistrict} onChange={(v) => set("crossDistrict", v)} />
        <Toggle
          id="ot"
          label={
            <>
              Contractor overtime pool <Tag className="ml-1">Assumed 20%</Tag>
            </>
          }
          checked={params.contractorOvertime}
          onChange={(v) => set("contractorOvertime", v)}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label={`Rounds per week: ${params.maxRounds}`}>
          <Slider min={1} max={5} step={1} value={[params.maxRounds]} onValueChange={([v]) => set("maxRounds", v)} aria-label="Announcement rounds per week" />
        </Field>
        <Field label="Seed">
          <Input
            type="number"
            inputMode="numeric"
            value={params.seed}
            onChange={(e) => set("seed", Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            className="h-8 font-mono"
            aria-label="Random seed"
          />
        </Field>
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={running} className="flex-1">
          <Play aria-hidden />
          {running ? "Running…" : dirty ? "Re-run with these settings" : "Run again"}
        </Button>
        <Button type="button" variant="outline" onClick={onReset} disabled={running || isDefault} aria-label="Back to the default run">
          <RotateCcw aria-hidden />
        </Button>
      </div>
    </form>
  );
}

function Field({ label, hint, children }: { label: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function Weight({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between text-xs">
        <span>{label}</span>
        <span className="font-mono tabular-nums text-muted-foreground">{value.toFixed(1)}</span>
      </div>
      <Slider min={0} max={1} step={0.1} value={[value]} onValueChange={([v]) => onChange(v)} aria-label={`Weight for ${label}`} />
    </div>
  );
}

function Toggle({ id, label, checked, onChange }: { id: string; label: React.ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={`dispatch-${id}`} className="text-sm font-normal">
        {label}
      </Label>
      <Switch id={`dispatch-${id}`} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
