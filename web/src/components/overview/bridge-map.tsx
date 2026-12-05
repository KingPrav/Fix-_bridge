"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Map, {
  Layer,
  Popup,
  Source,
  type MapLayerMouseEvent,
  type MapRef,
} from "react-map-gl/maplibre";
import type { FeatureCollection, Point } from "geojson";
import { setWorkerUrl } from "maplibre-gl";
import { conditionLabel } from "@/components/condition-badge";
import { Term } from "@/components/term";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ACTION_BANDS, type ActionBand } from "@/lib/actions";
import type { Condition } from "@/lib/types";
import { BANDS, formatProbability, priorityBand, ruleLabel, type Band } from "@/lib/priority";

// MapLibre 6 looks for its worker next to its own script, which a bundler moves.
// Serve it from public/ instead (copied there by the postinstall script).
if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

export interface MapPoint {
  id: string;
  bdept: string;
  lat: number;
  lon: number;
  adt: number | null;
  probability: number | null;
  actual: 0 | 1 | null;
  condition: Condition;
  town: string;
  road: string;
  action: ActionBand;
  flags: string[];
}

type ColourBy = "priority" | "action";

interface Props {
  id: string;
  bdept: string;
  probability: number;
  hasModel: boolean;
  actual: number;
  band: Band;
  adt: number;
  condition: Condition;
  town: string;
  road: string;
  action: ActionBand;
  flags: string;
}

const LAYER_ID = "bridges";
const LIGHT_STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const DARK_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

interface Palette {
  p1: string;
  p2: string;
  p3: string;
  p4: string;
  good: string;
  fair: string;
  poor: string;
  card: string;
  dark: boolean;
}

/** MapLibre paint cannot read CSS variables (or oklch), so paint each token on a canvas and read back rgb. */
function resolvePalette(): Palette {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const toRgb = (name: string, fallback: string) => {
    const v = css.getPropertyValue(name).trim();
    if (!ctx || !v) return fallback;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = fallback;
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  };
  return {
    p1: toRgb("--priority-1", "#b8bcc2"),
    p2: toRgb("--priority-2", "#c9a27a"),
    p3: toRgb("--priority-3", "#d0773f"),
    p4: toRgb("--priority-4", "#c4561a"),
    good: toRgb("--condition-good", "#2f7d4f"),
    fair: toRgb("--condition-fair", "#8a6a12"),
    poor: toRgb("--condition-poor", "#a8322d"),
    card: toRgb("--card", "#ffffff"),
    dark: root.classList.contains("dark"),
  };
}

export function BridgeMap({ points }: { points: MapPoint[] }) {
  const router = useRouter();
  const mapRef = useRef<MapRef>(null);
  const [palette, setPalette] = useState<Palette | null>(null);
  const [hover, setHover] = useState<(Props & { lon: number; lat: number }) | null>(null);
  const [colourBy, setColourBy] = useState<ColourBy>("priority");

  const data = useMemo<FeatureCollection<Point, Props>>(
    () => ({
      type: "FeatureCollection",
      // Ascending probability so the highest bands are drawn last (on top).
      features: [...points]
        .sort((a, b) => (a.probability ?? -1) - (b.probability ?? -1))
        .map((p) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [p.lon, p.lat] },
          properties: {
            id: p.id,
            bdept: p.bdept,
            // GeoJSON properties: no nulls, so carry a flag instead.
            probability: p.probability ?? 0,
            hasModel: p.probability != null,
            actual: p.actual ?? -1,
            band: priorityBand(p.probability),
            adt: p.adt ?? 0,
            condition: p.condition,
            town: p.town,
            road: p.road,
            action: p.action,
            flags: p.flags.join(" · "),
          },
        })),
    }),
    [points],
  );

  const bounds = useMemo<[[number, number], [number, number]] | null>(() => {
    if (!points.length) return null;
    let minLon = Infinity,
      minLat = Infinity,
      maxLon = -Infinity,
      maxLat = -Infinity;
    for (const p of points) {
      minLon = Math.min(minLon, p.lon);
      maxLon = Math.max(maxLon, p.lon);
      minLat = Math.min(minLat, p.lat);
      maxLat = Math.max(maxLat, p.lat);
    }
    return [
      [minLon, minLat],
      [maxLon, maxLat],
    ];
  }, [points]);

  // Refit when the region filter changes the point set.
  useEffect(() => {
    if (bounds && mapRef.current) mapRef.current.fitBounds(bounds, { padding: 40, duration: 0, maxZoom: 13 });
  }, [bounds]);

  // Re-read the tokens when the theme class on <html> changes.
  useEffect(() => {
    const obs = new MutationObserver(() => setPalette(resolvePalette()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  const onLoad = useCallback(() => {
    setPalette(resolvePalette());
    if (bounds && mapRef.current) mapRef.current.fitBounds(bounds, { padding: 40, duration: 0, maxZoom: 13 });
  }, [bounds]);

  const onMove = useCallback((e: MapLayerMouseEvent) => {
    const f = e.features?.[0];
    if (!f || f.geometry.type !== "Point") return setHover(null);
    const [lon, lat] = f.geometry.coordinates as [number, number];
    setHover({ ...(f.properties as Props), lon, lat });
  }, []);

  const onClick = useCallback(
    (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id;
      if (typeof id === "string") router.push(`/bridges/${encodeURIComponent(id)}`);
    },
    [router],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Color by</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={colourBy}
          onValueChange={(v) => v && setColourBy(v as ColourBy)}
          aria-label="Color the map by"
        >
          <ToggleGroupItem value="priority" className="px-3 text-xs">
            Priority (decision tree)
          </ToggleGroupItem>
          <ToggleGroupItem value="action" className="px-3 text-xs">
            FHWA action band
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="relative h-[460px] overflow-hidden rounded-lg border">
        <Map
          ref={mapRef}
          initialViewState={
            bounds
              ? { bounds, fitBoundsOptions: { padding: 40, maxZoom: 13 } }
              : { longitude: -71.8, latitude: 42.3, zoom: 7 }
          }
          mapStyle={palette?.dark ? DARK_STYLE : LIGHT_STYLE}
          interactiveLayerIds={palette ? [LAYER_ID] : []}
          cursor={hover ? "pointer" : "grab"}
          onLoad={onLoad}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
          onClick={onClick}
          dragRotate={false}
          style={{ width: "100%", height: "100%" }}
        >
          {palette && (
            <Source id="bridges-src" type="geojson" data={data}>
              <Layer
                id={LAYER_ID}
                type="circle"
                paint={{
                  "circle-color":
                    colourBy === "priority"
                      ? ["match", ["get", "band"], 4, palette.p4, 3, palette.p3, 2, palette.p2, palette.p1]
                      : [
                          "match",
                          ["get", "action"],
                          "rehab",
                          palette.poor,
                          "condition",
                          palette.fair,
                          palette.good,
                        ],
                  // Radius by average daily traffic.
                  "circle-radius": [
                    "interpolate",
                    ["linear"],
                    ["get", "adt"],
                    0,
                    4,
                    10000,
                    5.5,
                    40000,
                    8,
                    100000,
                    11,
                    200000,
                    13,
                  ],
                  "circle-stroke-color": palette.card,
                  "circle-stroke-width":
                    colourBy === "priority" ? ["case", ["<=", ["get", "band"], 2], 1, 0] : 1,
                  "circle-opacity": 0.95,
                }}
              />
            </Source>
          )}
          {hover && (
            <Popup
              longitude={hover.lon}
              latitude={hover.lat}
              closeButton={false}
              closeOnClick={false}
              offset={12}
              maxWidth="260px"
              className="[&_.maplibregl-popup-content]:rounded-md [&_.maplibregl-popup-content]:bg-popover [&_.maplibregl-popup-content]:px-3 [&_.maplibregl-popup-content]:py-2 [&_.maplibregl-popup-content]:text-popover-foreground [&_.maplibregl-popup-content]:shadow-sm"
            >
              <div className="flex flex-col gap-0.5 font-sans text-xs">
                <span className="text-sm font-medium">{hover.road || "Unnamed road"}</span>
                <span className="text-muted-foreground">
                  {hover.town} · <span className="font-mono">{hover.bdept}</span>
                </span>
                <span>
                  Priority{" "}
                  <span className="font-mono tabular-nums">
                    {formatProbability(hover.hasModel ? hover.probability : null)}
                  </span>{" "}
                  · {ruleLabel(hover.actual === 1 ? 1 : hover.actual === 0 ? 0 : null)}
                </span>
                <span className="text-muted-foreground">
                  Condition {conditionLabel(hover.condition)} · {ACTION_BANDS[hover.action].label}
                </span>
                {hover.flags && <span className="font-medium">Act now: {hover.flags}</span>}
              </div>
            </Popup>
          )}
        </Map>
      </div>
      {colourBy === "priority" ? <MapLegend palette={palette} /> : <ActionLegend palette={palette} />}
    </div>
  );
}

function MapLegend({ palette }: { palette: Palette | null }) {
  const colour = (b: Band) =>
    palette ? { 1: palette.p1, 2: palette.p2, 3: palette.p3, 4: palette.p4 }[b] : `var(--priority-${b})`;
  return (
    <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {BANDS.map(({ band, label, range }) => (
          <li key={band} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block size-2.5 rounded-full border border-border"
              style={{ background: colour(band) }}
            />
            <span className="font-medium text-foreground">{label}</span>
            <span>({range} chance)</span>
          </li>
        ))}
      </ul>
      <p>
        Color is the decision tree&apos;s estimate of how likely the bridge is to meet the{" "}
        <Term k="Priority Review" /> rule. It is a prediction from inventory fields, not a rating: hover to see
        whether the real ratings meet the rule, click to open the bridge. Dot size is <Term k="ADT" />.
      </p>
    </div>
  );
}

const ACTION_ORDER: ActionBand[] = ["rehab", "condition", "cyclical"];

function ActionLegend({ palette }: { palette: Palette | null }) {
  const colour = (a: ActionBand) =>
    palette
      ? { rehab: palette.poor, condition: palette.fair, cyclical: palette.good }[a]
      : { rehab: "var(--condition-poor)", condition: "var(--condition-fair)", cyclical: "var(--condition-good)" }[a];
  return (
    <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {ACTION_ORDER.map((a) => (
          <li key={a} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block size-2.5 rounded-full border border-border"
              style={{ background: colour(a) }}
            />
            <span className="font-medium text-foreground">{ACTION_BANDS[a].label}</span>
            <span>({ACTION_BANDS[a].nbi.replace("Lowest NBI rating ", "lowest rating ")})</span>
          </li>
        ))}
      </ul>
      <p>
        Color is the FHWA work type from the lowest of <Term k="Item 58">Items 58</Term>/
        <Term k="Item 59">59</Term>/<Term k="Item 60">60</Term>, as in the{" "}
        <cite className="not-italic">Bridge Preservation Guide</cite> (2018). Dot size is <Term k="ADT" />.
      </p>
    </div>
  );
}
