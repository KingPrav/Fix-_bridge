"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, CircleAlert, Crosshair, LoaderCircle, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ClosureType, LngLat, WorkZoneScenario } from "@/lib/traffic/types";
import { cn } from "@/lib/utils";
import { bridgeDims } from "./bridge-model";
import { AssumptionsPanel, BridgePanel, Legend, ScenarioPanel, ThresholdPanel, type DayType } from "./panels";
import type { ScenePalette, SceneStatus } from "./work-zone-scene";
import { SourceTag } from "./tags";
import { hh } from "./threshold-chart";
import { SPEED_BINS, speedBin } from "./traffic";

const Scene = dynamic(() => import("./work-zone-scene"), {
  ssr: false,
  loading: () => <div className="size-full bg-muted" aria-hidden />,
});

export interface Initial {
  closure: ClosureType;
  day: DayType;
  hour: number;
}

interface Fallback {
  id: string;
  name: string;
  bdept: string;
  town: string;
  center: LngLat;
}

type Load = { state: "loading" } | { state: "ok"; data: WorkZoneScenario } | { state: "error"; message: string };

const HOUR_STEP_MS = 2200;
const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeMotion(cb: () => void) {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function subscribeTheme(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}

/** CSS tokens (oklch) to rgb triples, which deck.gl needs. */
function resolvePalette(): ScenePalette {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const toRgb = (name: string, fallback: string): [number, number, number] => {
    const v = css.getPropertyValue(name).trim();
    if (!ctx) return [194, 65, 12];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = fallback;
    if (v) ctx.fillStyle = v;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  };
  const dark = root.classList.contains("dark");
  const accent = toRgb("--priority", "#c2410c");
  return {
    dark,
    accent,
    // Free flow and slowed are neutral blues/greys; only congestion takes the attention accent.
    speed: dark
      ? { free: [106, 166, 224], slowed: [154, 164, 178], congested: accent }
      : { free: [47, 102, 144], slowed: [91, 101, 115], congested: accent },
    detour: dark ? [150, 160, 175] : [91, 101, 115],
  };
}

export function WorkZoneView({ initial, fallback }: { initial: Initial; fallback: Fallback }) {
  const [closure, setClosure] = useState<ClosureType>(initial.closure);
  const [day, setDay] = useState<DayType>(initial.day);
  const [hour, setHour] = useState(initial.hour);
  const [playing, setPlaying] = useState(false);
  const [animateChoice, setAnimate] = useState<boolean | null>(null);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [status, setStatus] = useState<SceneStatus | null>(null);
  const [recenter, setRecenter] = useState(0);
  const cache = useRef(new Map<string, WorkZoneScenario>());

  // Respect reduced motion: vehicles start still (the switch turns them on).
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(REDUCED).matches, () => false);
  const animate = animateChoice ?? !reduced;
  // Re-read the colour tokens when the theme class on <html> changes.
  const themeKey = useSyncExternalStore(subscribeTheme, () => document.documentElement.className, () => null);
  const palette = useMemo(() => (themeKey == null ? null : resolvePalette()), [themeKey]);

  // Fetch the scenario for the closure and day (hours come with it).
  useEffect(() => {
    const key = `${closure}|${day}`;
    const hit = cache.current.get(key);
    if (hit) {
      setLoad({ state: "ok", data: hit });
      return;
    }
    const ctrl = new AbortController();
    const url = `/api/traffic/scenario?id=${encodeURIComponent(fallback.id)}&closure=${closure}&day=${day}`;
    fetch(url, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? "The traffic model endpoint is not available yet (HTTP 404)." : `The traffic model returned HTTP ${r.status}.`);
        return (await r.json()) as WorkZoneScenario;
      })
      .then((data) => {
        cache.current.set(key, data);
        setLoad({ state: "ok", data });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setLoad({ state: "error", message: e.message });
      });
    return () => ctrl.abort();
  }, [closure, day, fallback.id]);

  // Keep the URL shareable without re-rendering the server page.
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("closure", closure);
    u.searchParams.set("day", day);
    u.searchParams.set("hour", String(hour));
    window.history.replaceState(window.history.state, "", u);
  }, [closure, day, hour]);

  // Play through the day; never starts on its own.
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setHour((h) => (h + 1) % 24), HOUR_STEP_MS);
    return () => clearInterval(t);
  }, [playing]);

  const scenario = load.state === "ok" ? load.data : null;
  const updating = load.state === "loading" || (scenario != null && (scenario.zone.closure !== closure || scenario.dayType !== day));
  const flow = scenario?.hours[hour] ?? null;
  const dims = useMemo(
    () => (scenario ? bridgeDims(scenario.bridge, scenario.bridge.traffic?.trafficDirection ?? null) : null),
    [scenario],
  );
  const live = scenario?.live ?? null;
  const liveLabel = live
    ? `Live · TomTom · ${new Date(live.fetchedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`
    : null;

  const onStatus = useCallback((s: SceneStatus) => setStatus(s), []);
  const onClosure = useCallback((c: ClosureType) => setClosure(c), []);

  return (
    <div className="relative -mx-6 -my-5 flex flex-col lg:block lg:h-[calc(100svh-3rem)]">
      <div className="relative h-[62svh] w-full overflow-hidden bg-muted lg:absolute lg:inset-0 lg:h-full">
        {palette && (
          <Scene
            scenario={scenario}
            fallbackCenter={scenario?.bridge.center ?? fallback.center}
            hour={hour}
            animate={animate}
            palette={palette}
            showLive={scenario?.liveStatus === "on"}
            recenterKey={recenter}
            onStatus={onStatus}
          />
        )}
      </div>

      {/* Title strip */}
      <div className="pointer-events-none relative z-10 flex flex-wrap items-start gap-2 p-3 lg:absolute lg:inset-x-0 lg:top-0">
        <Card size="sm" className="pointer-events-auto flex-row items-center gap-3 px-3 py-2 lg:w-[360px]">
          <Button asChild variant="ghost" size="icon" className="size-8 shrink-0">
            <Link href="/live" aria-label="All work zones">
              <ArrowLeft className="size-4" strokeWidth={1.75} />
            </Link>
          </Button>
          <div className="flex min-w-0 flex-col">
            <h1 className="truncate text-sm font-semibold" title={scenario?.bridge.name ?? fallback.name}>
              {scenario?.bridge.name ?? fallback.name}
            </h1>
            <span className="truncate text-xs text-muted-foreground">
              Work zone 3D · <span className="font-mono">{fallback.bdept}</span> · {fallback.town}
            </span>
          </div>
        </Card>
        <div className="pointer-events-auto ml-auto flex items-center gap-2">
          {scenario && scenario.liveStatus !== "on" && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={0}
                  className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-xs text-muted-foreground"
                >
                  <Radio className="size-4" strokeWidth={1.75} aria-hidden />
                  {scenario.liveStatus === "no-key" ? "Live traffic off: add TOMTOM_API_KEY" : "Live traffic unavailable"}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-64 text-xs">
                {scenario.liveStatus === "no-key"
                  ? "Set TOMTOM_API_KEY on the server to colour vehicles by live speed and draw the detour road. The key never reaches the browser."
                  : "The TomTom call failed; the view shows modelled flow."}
              </TooltipContent>
            </Tooltip>
          )}
          {liveLabel && <SourceTag tag={liveLabel} className="bg-card py-1.5" />}
          <Button variant="outline" size="sm" className="bg-card" onClick={() => setRecenter((k) => k + 1)}>
            <Crosshair className="size-4" strokeWidth={1.75} aria-hidden />
            Recentre
          </Button>
        </div>
      </div>

      {/* Left: scenario, bridge, assumptions */}
      <Card
        size="sm"
        className="z-10 m-3 mt-0 gap-0 py-0 lg:absolute lg:top-[76px] lg:bottom-3 lg:left-0 lg:m-0 lg:ml-3 lg:w-[360px]"
      >
        <Tabs defaultValue="scenario" className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="border-b p-3">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="scenario">Scenario</TabsTrigger>
              <TabsTrigger value="bridge">Bridge</TabsTrigger>
              <TabsTrigger value="assumptions">Assumptions</TabsTrigger>
            </TabsList>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <TabsContent value="scenario">
              <ScenarioPanel
                closure={closure}
                day={day}
                hour={hour}
                playing={playing}
                animate={animate}
                flow={flow}
                lanesOpen={scenario?.zone.lanesOpen ?? null}
                lanesTotal={scenario?.bridge.lanesOn ?? null}
                onClosure={onClosure}
                onDay={setDay}
                onHour={setHour}
                onPlaying={setPlaying}
                onAnimate={setAnimate}
              />
            </TabsContent>
            <TabsContent value="bridge">
              {scenario ? <BridgePanel b={scenario.bridge} dims={dims} status={status} /> : <PanelSkeleton />}
            </TabsContent>
            <TabsContent value="assumptions">
              {scenario ? <AssumptionsPanel s={scenario} /> : <PanelSkeleton />}
            </TabsContent>
          </div>
        </Tabs>
      </Card>

      {/* Right: threshold over legend */}
      <div className="z-10 m-3 mt-0 flex flex-col gap-3 lg:absolute lg:top-[76px] lg:right-0 lg:bottom-3 lg:m-0 lg:mr-3 lg:w-[392px]">
        <Card size="sm" className="min-h-0 shrink gap-0 py-0">
          <div className="flex items-center justify-between border-b px-3 py-2.5">
            <h2 className="text-sm font-semibold">Does the bridge plus detour hold?</h2>
            {updating && load.state !== "error" && (
              <LoaderCircle className="size-4 animate-spin text-muted-foreground" strokeWidth={1.75} aria-label="Updating" />
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {load.state === "error" ? (
              <EmptyState message={load.message} />
            ) : scenario ? (
              <div className={cn(updating && "opacity-60")}>
                <ThresholdPanel s={scenario} hour={hour} />
              </div>
            ) : (
              <PanelSkeleton />
            )}
          </div>
        </Card>

        {palette && (
          <Card size="sm" className="shrink-0 px-3">
            <Legend palette={palette} status={status} s={scenario} liveLabel={liveLabel} />
          </Card>
        )}
      </div>

      {/* Now strip: what the animation shows this hour */}
      {scenario && flow && (
        <div className="pointer-events-none z-10 hidden lg:absolute lg:right-[408px] lg:bottom-3 lg:left-[384px] lg:flex lg:justify-center">
          <Card size="sm" className="pointer-events-auto max-w-full flex-row items-center gap-3 px-3 py-2 text-xs">
            <span className="font-mono text-xl font-medium tabular-nums">{hh(hour)}</span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="whitespace-nowrap">
                <span className="font-mono tabular-nums">{Math.round(flow.servedVph).toLocaleString("en-US")}</span>{" "}
                <span className="text-muted-foreground">veh/h on bridge ·</span>{" "}
                <span className="font-mono tabular-nums">{Math.round(flow.divertedVph).toLocaleString("en-US")}</span>{" "}
                <span className="text-muted-foreground">
                  detoured{status && !status.detourKnown && flow.divertedVph > 0 ? " (route unknown)" : ""}
                </span>
              </span>
              <span className="flex items-center gap-2 whitespace-nowrap">
                {status?.speedRatio != null && flow.servedVph > 0 ? (
                  <span>
                    <span className="text-muted-foreground">Speed</span>{" "}
                    {SPEED_BINS.find((b) => b.bin === speedBin(status.speedRatio!))?.label}{" "}
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {Math.round(status.speedRatio * 100)}% of free flow
                    </span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">No traffic on the bridge</span>
                )}
                <SourceTag tag={liveLabel ?? "Modelled flow"} />
              </span>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true">
      <Skeleton className="h-6 w-24" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-start gap-2 py-4 text-sm">
      <CircleAlert className="size-5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
      <p className="font-medium">Traffic model unavailable</p>
      <p className="text-xs text-muted-foreground">
        {message} The map shows the bridge location only; no traffic numbers are drawn until the model answers.
      </p>
    </div>
  );
}
