"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Map, { type MapRef } from "react-map-gl/maplibre";
import { setWorkerUrl, type FilterSpecification, type Map as MlMap } from "maplibre-gl";
import { MapLibreOverlay } from "@deck.gl/maplibre";
import { AmbientLight, COORDINATE_SYSTEM, DirectionalLight, LightingEffect, type Layer } from "@deck.gl/core";
import { PathLayer } from "@deck.gl/layers";
import { TripsLayer } from "@deck.gl/geo-layers";
import { SimpleMeshLayer, type SimpleMeshLayerProps } from "@deck.gl/mesh-layers";
import { PathStyleExtension } from "@deck.gl/extensions";
import type { LngLat, WorkZoneScenario } from "@/lib/traffic/types";
import { bridgeDims, buildBridge, buildWorkZone, laneCenter, type Material, type Part } from "./bridge-model";
import { boxMesh, placeMatrix, prismMesh, wedgeMesh } from "./meshes";
import { closestOnSegment, hashString, localFrame, sub, len, type V2, type V3 } from "./geo";
import { findRoadAxis } from "./road";
import {
  detourLanes,
  LOOP_SEC,
  mainLanes,
  makeTrips,
  roadProfile,
  speedBin,
  tripAt,
  type LanePath,
  type SpeedBin,
  type Trip,
} from "./traffic";

if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

const LIGHT_STYLE = "https://tiles.openfreemap.org/styles/positron";
const DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";
const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

type RGB = [number, number, number];

export interface ScenePalette {
  dark: boolean;
  accent: RGB;
  speed: Record<SpeedBin, RGB>;
  detour: RGB;
}

export interface SceneStatus {
  road: "searching" | "osm" | "api" | "none";
  roadClass?: string;
  drawn: { main: number; detour: number; per: number };
  speedRatio: number | null;
  detourKnown: boolean;
}

interface Props {
  scenario: WorkZoneScenario | null;
  fallbackCenter: LngLat;
  hour: number;
  animate: boolean;
  palette: ScenePalette;
  showLive: boolean;
  recenterKey: number;
  onStatus: (s: SceneStatus) => void;
}

// Plain attribute objects; deck.gl's Mesh type wants loaders.gl's MeshAttributes shape.
type MeshProp = SimpleMeshLayerProps["mesh"];
const MESHES = {
  box: boxMesh() as unknown as MeshProp,
  wedge: wedgeMesh() as unknown as MeshProp,
  cyl: prismMesh(14) as unknown as MeshProp,
};

const lighting = new LightingEffect({
  ambient: new AmbientLight({ color: [255, 255, 255], intensity: 1.15 }),
  sun: new DirectionalLight({ color: [255, 250, 240], intensity: 1.6, direction: [-1, -2.2, -3] }),
  fill: new DirectionalLight({ color: [200, 215, 235], intensity: 0.5, direction: [2, 1, -1] }),
});

const MATERIAL = { ambient: 0.5, diffuse: 0.6, shininess: 24, specularColor: [50, 54, 60] as RGB };

function materialColours(p: ScenePalette): Record<Material, RGB> {
  return {
    concrete: p.dark ? [150, 155, 162] : [200, 203, 208],
    steel: p.dark ? [104, 118, 136] : [118, 132, 150],
    deck: [70, 75, 82],
    earth: p.dark ? [92, 98, 90] : [184, 188, 176],
    parapet: p.dark ? [170, 174, 180] : [222, 224, 228],
    cone: p.accent,
    barrier: p.accent,
    barrierAlt: [236, 237, 239],
    dark: [48, 52, 58],
    truck: [232, 234, 237],
    lamp: [255, 196, 120],
  };
}

function pointInRing(p: V2, ring: V2[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when a building outline covers the road or comes within `halfW` of its centreline. */
function ringNearCorridor(ring: V2[], line: V2[], halfW: number) {
  for (const p of line) if (pointInRing(p, ring)) return true;
  for (const v of ring) {
    for (let i = 0; i < line.length - 1; i++) {
      if (closestOnSegment(v, line[i], line[i + 1]).d < halfW) return true;
    }
  }
  return false;
}

/** Best alignment we have: the API route if it is real geometry, else the OSM road, else none. */
function axisFromApi(s: WorkZoneScenario) {
  const main = s.routes.find((r) => r.id === "main");
  if (!main || main.geometryKnown === false || main.coords.length < 2) return null;
  const f = localFrame(s.bridge.center);
  const pts = main.coords.map((c) => f.toLocal(c));
  let best = { d: Infinity, s: 0, q: [0, 0] as V2 };
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const c = closestOnSegment([0, 0], pts[i], pts[i + 1]);
    const l = len(sub(pts[i + 1], pts[i]));
    if (c.d < best.d) best = { d: c.d, s: acc + c.t * l, q: c.q };
    acc += l;
  }
  return { center: f.toLngLat(best.q), path: main.coords, centerS: best.s, bearing: s.bridge.bearing ?? 0 };
}

export default function WorkZoneScene({
  scenario,
  fallbackCenter,
  hour,
  animate,
  palette,
  showLive,
  recenterKey,
  onStatus,
}: Props) {
  const mapRef = useRef<MapRef>(null);
  const overlayRef = useRef<MapLibreOverlay | null>(null);
  const [ready, setReady] = useState(false);
  const [osm, setOsm] = useState<ReturnType<typeof findRoadAxis> | "none" | null>(null);
  const flown = useRef(false);

  const bridge = scenario?.bridge ?? null;
  const apiAxis = useMemo(() => (scenario ? axisFromApi(scenario) : null), [scenario]);

  // Find the road in the basemap tiles once the map is idle around the bridge.
  useEffect(() => {
    if (!ready || !bridge || apiAxis || osm) return;
    const map = mapRef.current?.getMap();
    if (!map) return;
    let tries = 0;
    const attempt = () => {
      const r = findRoadAxis(map as unknown as MlMap, bridge.center, bridge.bearing);
      tries++;
      if (r) setOsm(r);
      else if (tries >= 3) setOsm("none");
      else map.once("idle", attempt);
    };
    if (map.loaded()) attempt();
    else map.once("idle", attempt);
  }, [ready, bridge, apiAxis, osm]);

  const axis = apiAxis ?? (osm && osm !== "none" ? osm : null);
  const origin: LngLat = axis?.center ?? bridge?.center ?? fallbackCenter;

  const dims = useMemo(
    () => (bridge ? bridgeDims(bridge, bridge.traffic?.trafficDirection ?? null) : null),
    [bridge],
  );

  // Static scene: profile, lanes, bridge parts and work zone.
  const scene = useMemo(() => {
    if (!scenario || !dims || !axis) return null;
    const f = localFrame(origin);
    const pts = axis.path.map((c) => f.toLocal(c));
    const profile = roadProfile(pts, axis.centerS, dims);
    const mid = profile.place(0, 0);
    const u = mid.dir;
    const bridgeParts = buildBridge(dims, u).map((p) => ({
      ...p,
      m: [...p.m.slice(0, 12), p.m[12] + mid.p[0], p.m[13] + mid.p[1], p.m[14], 1],
    }));
    const wz = buildWorkZone(dims, scenario.zone, (s, b) => {
      const r = profile.place(s, b);
      return { p: [r.p[0], r.p[1], r.p[2] + 0.02] as V3, dir: r.dir };
    });
    const lanes = mainLanes(profile, dims, wz.closedLanes);
    const detourRoute = scenario.routes.find((r) => r.id === "detour" && r.geometryKnown !== false && r.coords.length > 1);
    const detour = detourRoute
      ? detourLanes(detourRoute.coords.map((c) => [...f.toLocal(c), 0.4] as V3))
      : null;
    // Centreline samples around the bridge and ramps, used to ghost buildings that sit over
    // or right beside the road (air-rights decks would otherwise hide the model).
    const reach = dims.L / 2 + dims.ramp + 30;
    const corridor: V2[] = [];
    for (let s = -reach; s <= reach; s += 8) {
      const p = profile.place(s, 0).p;
      corridor.push([p[0], p[1]]);
    }
    const corridorHalfW = dims.W / 2 + 18;
    return { profile, u, bridgeParts, wz, lanes, detour, detourRoute, f, corridor, corridorHalfW };
  }, [scenario, dims, axis, origin]);

  // Trips for the selected hour.
  const traffic = useMemo(() => {
    if (!scenario || !scene || !dims) return null;
    const h = scenario.hours[hour];
    if (!h) return null;
    const mainRoute = scenario.routes.find((r) => r.id === "main");
    const freeKph =
      scenario.live?.freeFlowSpeedKph ??
      (mainRoute && mainRoute.travelMin > 0 ? (mainRoute.lengthKm / mainRoute.travelMin) * 60 : 50);
    let ratio: number;
    if (scenario.live && scenario.live.freeFlowSpeedKph > 0) {
      ratio = scenario.live.currentSpeedKph / scenario.live.freeFlowSpeedKph;
    } else {
      // Spread the hour's modelled delay over the road we draw.
      const freeSec = scene.profile.length / (freeKph / 3.6);
      ratio = freeSec / (freeSec + h.delayMinPerVeh * 60);
    }
    ratio = Math.max(0.02, Math.min(1, ratio));
    const truckShare = (bridge?.traffic?.truckPct ?? 0) / 100;
    const shareA = dims.nB === 0 ? 1 : 0.5;
    const seed = hashString(`${bridge?.id}|${scenario.zone.closure}|${scenario.dayType}|${hour}`);
    const mainList: LanePath[] = [...scene.lanes.A, ...scene.lanes.B];
    const mainDir = {
      A: scene.lanes.A.map((_, i) => i),
      B: scene.lanes.B.map((_, i) => i + scene.lanes.A.length),
    };
    const main = makeTrips(mainList, 0, mainDir, { vph: h.servedVph, freeKph, ratio, shareA, truckShare }, "main", seed);
    let detourTrips: Trip[] = [];
    let detourPer = 1;
    const detourList: LanePath[] = scene.detour ? [...scene.detour.A, ...scene.detour.B] : [];
    if (scene.detour && scene.detourRoute && h.divertedVph > 0) {
      const dKph = scene.detourRoute.travelMin > 0 ? (scene.detourRoute.lengthKm / scene.detourRoute.travelMin) * 60 : freeKph;
      const cong = scene.detourRoute.congestion;
      const dRatio = cong?.length ? cong.reduce((a, b) => a + b, 0) / cong.length : 1;
      const r = makeTrips(detourList, 0, { A: [0], B: [1] }, { vph: h.divertedVph, freeKph: dKph, ratio: dRatio, shareA: 0.5, truckShare }, "detour", seed + 1, 500);
      detourTrips = r.trips;
      detourPer = r.per;
    }
    return { main: main.trips, detour: detourTrips, per: Math.max(main.per, detourPer), mainList, detourList, ratio };
  }, [scenario, scene, dims, hour, bridge]);

  useEffect(() => {
    onStatus({
      road: apiAxis ? "api" : osm === "none" ? "none" : osm ? "osm" : "searching",
      roadClass: osm && osm !== "none" ? osm.roadClass : undefined,
      drawn: {
        main: traffic ? traffic.main.filter((t) => t.t0 >= 0).length : 0,
        detour: traffic ? traffic.detour.filter((t) => t.t0 >= 0).length : 0,
        per: traffic?.per ?? 1,
      },
      speedRatio: traffic?.ratio ?? null,
      detourKnown: !!scene?.detour,
    });
  }, [apiAxis, osm, traffic, scene, onStatus]);

  const colours = useMemo(() => materialColours(palette), [palette]);

  const staticLayers = useMemo(() => {
    const layers: Layer[] = [];
    if (!scene || !dims) return layers;
    const common = {
      coordinateSystem: COORDINATE_SYSTEM.METER_OFFSETS,
      coordinateOrigin: [origin[0], origin[1], 0] as [number, number, number],
    };
    const road = scene.profile.path.map((p) => [p[0], p[1], p[2] + 0.03] as V3);
    layers.push(
      new PathLayer({
        id: "road",
        ...common,
        data: [{ path: road }],
        getPath: (d: { path: V3[] }) => d.path,
        getWidth: dims.RW + 0.6,
        widthUnits: "meters",
        widthMinPixels: 3,
        getColor: palette.dark ? [62, 66, 73] : [92, 97, 105],
        jointRounded: true,
        billboard: false,
      }),
    );
    // Lane lines follow the alignment; the centre line is solid, the others dashed.
    const lines: { path: V3[]; dash: [number, number] }[] = [];
    for (let i = 1; i < dims.lanes; i++) {
      const b = -dims.RW / 2 + dims.laneW * i;
      const solid = i === dims.nB && dims.nB > 0;
      const path = scene.profile.path.map((_, k) => k).map((k) => {
        const p = scene.profile.path;
        const a = p[Math.max(0, k - 1)];
        const c = p[Math.min(p.length - 1, k + 1)];
        const dx = c[0] - a[0];
        const dy = c[1] - a[1];
        const l = Math.hypot(dx, dy) || 1;
        return [p[k][0] + (dy / l) * b, p[k][1] - (dx / l) * b, p[k][2] + 0.06] as V3;
      });
      lines.push({ path, dash: solid ? [0, 0] : [20, 60] });
    }
    layers.push(
      new PathLayer({
        id: "lane-lines",
        ...common,
        data: lines,
        getPath: (d: { path: V3[] }) => d.path,
        getWidth: 0.15,
        widthUnits: "meters",
        widthMinPixels: 1,
        getColor: [236, 238, 240, 220],
        getDashArray: (d: { dash: [number, number] }) => d.dash,
        dashJustified: true,
        extensions: [new PathStyleExtension({ dash: true })],
        billboard: false,
      }),
    );
    // Closed lanes drawn as pale pavement; the orange cones and barriers mark the edge.
    if (scenario && scenario.zone.closure !== "none" && scene.wz.closedLanes.size) {
      const ids = [...scene.wz.closedLanes].sort((a, b) => a - b);
      const bMid = (laneCenter(dims, ids[0]) + laneCenter(dims, ids[ids.length - 1])) / 2;
      const w = ids.length * dims.laneW;
      const full = scenario.zone.closure === "full";
      const s0 = full ? -dims.L / 2 - dims.ramp : -dims.L / 2 - 25;
      const s1 = full ? dims.L / 2 + dims.ramp : dims.L / 2 + 10;
      const path: V3[] = [];
      for (let s = s0; s <= s1; s += 4) {
        const r = scene.profile.place(s, bMid);
        path.push([r.p[0], r.p[1], r.p[2] + 0.05]);
      }
      layers.push(
        new PathLayer({
          id: "closed-lanes",
          ...common,
          data: [{ path }],
          getPath: (d: { path: V3[] }) => d.path,
          getWidth: w,
          widthUnits: "meters",
          getColor: (palette.dark ? [120, 126, 136, 200] : [226, 229, 233, 230]) as [number, number, number, number],
          billboard: false,
        }),
      );
    }
    if (scene.detour) {
      layers.push(
        new PathLayer({
          id: "detour",
          ...common,
          data: [{ path: scene.detour.A[0].path }],
          getPath: (d: { path: V3[] }) => d.path,
          getWidth: 9,
          widthUnits: "meters",
          widthMinPixels: 4,
          getColor: [...palette.detour, 150] as [number, number, number, number],
          jointRounded: true,
          capRounded: true,
          billboard: false,
        }),
      );
    }
    const parts = [...scene.bridgeParts, ...scene.wz.parts];
    for (const mesh of ["box", "wedge", "cyl"] as const) {
      const data = parts.filter((p) => (p.mesh ?? "box") === mesh);
      if (!data.length) continue;
      layers.push(
        new SimpleMeshLayer<Part>({
          id: `bridge-${mesh}`,
          ...common,
          data,
          mesh: MESHES[mesh],
          getPosition: [0, 0, 0],
          getTransformMatrix: (d) => d.m,
          getColor: (d) => colours[d.mat],
          material: MATERIAL,
        }),
      );
    }
    return layers;
  }, [scene, dims, origin, palette, colours, scenario]);

  // Animation: rebuild only the vehicle layers each frame.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const common = {
      coordinateSystem: COORDINATE_SYSTEM.METER_OFFSETS,
      coordinateOrigin: [origin[0], origin[1], 0] as [number, number, number],
    };
    const all = traffic ? [...traffic.main, ...traffic.detour] : [];
    const laneOf = (t: Trip) => (t.route === "main" ? traffic!.mainList[t.lane] : traffic!.detourList[t.lane]);
    const colourOf = (t: Trip) => palette.speed[speedBin(t.ratio)];
    const frame = (time: number) => {
      const cars: { m: number[]; c: RGB }[] = [];
      for (const t of all) {
        const at = tripAt(t, laneOf(t), time);
        if (!at) continue;
        const size: V3 = t.truck ? [11, 2.5, 3.2] : [4.4, 1.85, 1.45];
        cars.push({ m: placeMatrix([at.p[0], at.p[1], at.p[2] + size[2] / 2 + 0.05], at.dir, 0, size), c: colourOf(t) });
      }
      const layers: Layer[] = [
        ...staticLayers,
        new TripsLayer<Trip>({
          id: "trails",
          ...common,
          data: all,
          getPath: (t) => laneOf(t).path,
          getTimestamps: (t) => t.timestamps,
          getColor: colourOf,
          getWidth: 1.4,
          widthUnits: "meters",
          widthMinPixels: 2,
          capRounded: true,
          jointRounded: true,
          fadeTrail: true,
          trailLength: 7,
          currentTime: time,
          opacity: 0.55,
          billboard: false,
          updateTriggers: { getColor: [palette] },
        }),
      ];
      // deck.gl reads the first row to detect a transform matrix, so skip the layer when empty.
      if (cars.length) {
        layers.push(
          new SimpleMeshLayer<{ m: number[]; c: RGB }>({
            id: "cars",
            ...common,
            data: cars,
            mesh: MESHES.box,
            getPosition: [0, 0, 0],
            getTransformMatrix: (d) => d.m,
            getColor: (d) => d.c,
            material: MATERIAL,
          }),
        );
      }
      // Draw under the building layers so ghosted (translucent) buildings blend over the
      // model and solid ones still occlude it by depth.
      const map = mapRef.current?.getMap();
      const beforeId = map?.getLayer("buildings-ghost") ? "buildings-ghost" : map?.getLayer("buildings-3d") ? "buildings-3d" : undefined;
      overlay.setProps({ layers: beforeId ? layers.map((l) => l.clone({ beforeId } as Partial<Layer["props"]>)) : layers, effects: [lighting] });
      // Interleaved deck draws inside MapLibre's render pass, so ask the map for a frame.
      mapRef.current?.getMap().triggerRepaint();
    };
    if (!animate) {
      frame(LOOP_SEC * 0.4);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      frame((((now - t0) / 1000) % LOOP_SEC + LOOP_SEC * 0.4) % LOOP_SEC);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [traffic, staticLayers, animate, origin, palette, ready]);

  // Camera: fly in once the alignment is known, and again on "Recentre".
  const flyIn = useCallback(
    (instant: boolean) => {
      const map = mapRef.current;
      if (!map || !dims) return;
      const bearing = axis ? (axis.bearing ?? 0) : 0;
      const extent = Math.max(dims.L * 2.2, dims.L + 140);
      const lat = origin[1];
      const w = map.getContainer().clientWidth;
      const wide = w > 1024;
      const usable = wide ? w - 760 : w;
      const zoom = Math.max(15.5, Math.min(19, Math.log2((usable * 156543 * Math.cos((lat * Math.PI) / 180)) / (extent * 0.95))));
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      map.flyTo({
        center: origin,
        zoom,
        pitch: 62,
        bearing: (bearing + 55) % 360,
        padding: wide ? { left: 380, right: 400, top: 72, bottom: 24 } : { left: 0, right: 0, top: 0, bottom: 0 },
        duration: instant || reduce ? 0 : 3600,
        essential: false,
      });
    },
    [dims, axis, origin],
  );

  useEffect(() => {
    if (!ready || !dims || flown.current) return;
    if (!axis && osm !== "none") return;
    flown.current = true;
    flyIn(false);
  }, [ready, dims, axis, osm, flyIn]);

  useEffect(() => {
    if (recenterKey > 0) flyIn(false);
  }, [recenterKey, flyIn]);

  // Basemap extras: hillshade, 3D buildings, sky and (when live) TomTom flow tiles.
  const addExtras = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map || !map.isStyleLoaded()) return;
    const layers = map.getStyle().layers ?? [];
    const firstSymbol = layers.find((l) => l.type === "symbol")?.id;
    const firstRoad = layers.find((l) => /road|highway|transportation|tunnel|bridge/.test(l.id) && l.type === "line")?.id;
    if (!map.getSource("dem")) {
      map.addSource("dem", { type: "raster-dem", tiles: [TERRARIUM], tileSize: 256, maxzoom: 15, encoding: "terrarium" });
    }
    if (!map.getLayer("hillshade")) {
      map.addLayer(
        {
          id: "hillshade",
          type: "hillshade",
          source: "dem",
          paint: {
            "hillshade-exaggeration": 0.35,
            "hillshade-shadow-color": palette.dark ? "rgba(0,0,0,0.5)" : "rgba(60,70,85,0.35)",
            "hillshade-highlight-color": palette.dark ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.4)",
            "hillshade-accent-color": "rgba(0,0,0,0)",
          },
        },
        firstRoad,
      );
    }
    if (!map.getLayer("buildings-3d") && map.getSource("openmaptiles")) {
      map.addLayer(
        {
          id: "buildings-3d",
          type: "fill-extrusion",
          source: "openmaptiles",
          "source-layer": "building",
          minzoom: 13,
          paint: {
            "fill-extrusion-color": palette.dark ? "#2c3139" : "#dfe2e6",
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.9,
            "fill-extrusion-vertical-gradient": true,
          },
        },
        firstSymbol,
      );
    }
    map.setSky({
      "sky-color": palette.dark ? "#141820" : "#dfe6ee",
      "horizon-color": palette.dark ? "#262c36" : "#f1f3f6",
      "fog-color": palette.dark ? "#1b1f27" : "#eef1f4",
      "sky-horizon-blend": 0.6,
      "horizon-fog-blend": 0.7,
      "fog-ground-blend": 0.85,
      "atmosphere-blend": 0,
    });
  }, [palette.dark]);

  // Ghost the buildings over or beside the road near the bridge (by feature id).
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !ready || !scene) return;
    const ghost = new Set<number>();
    const apply = () => {
      addExtras();
      if (!map.getLayer("buildings-3d")) return;
      for (const ft of map.querySourceFeatures("openmaptiles", { sourceLayer: "building" })) {
        if (typeof ft.id !== "number" || ghost.has(ft.id)) continue;
        const g = ft.geometry;
        const rings = g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : [];
        if (rings.some((r) => ringNearCorridor(r.map((c) => scene.f.toLocal(c as LngLat)), scene.corridor, scene.corridorHalfW))) {
          ghost.add(ft.id);
        }
      }
      const ids = ["literal", [...ghost]];
      const inGhost = ["in", ["id"], ids] as unknown as FilterSpecification;
      map.setFilter("buildings-3d", ["!", inGhost] as unknown as FilterSpecification);
      if (!map.getLayer("buildings-ghost")) {
        map.addLayer(
          {
            id: "buildings-ghost",
            type: "fill-extrusion",
            source: "openmaptiles",
            "source-layer": "building",
            minzoom: 13,
            filter: inGhost,
            paint: {
              "fill-extrusion-color": palette.dark ? "#3a404a" : "#e3e6ea",
              "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-opacity": 0.18,
            },
          },
          "buildings-3d",
        );
      } else {
        map.setFilter("buildings-ghost", inGhost);
      }
    };
    const onIdle = () => apply();
    apply();
    map.on("idle", onIdle);
    map.on("style.load", apply);
    // A few passes as tiles arrive, then stop listening to idle.
    const stop = setTimeout(() => map.off("idle", onIdle), 15000);
    return () => {
      clearTimeout(stop);
      map.off("idle", onIdle);
      map.off("style.load", apply);
    };
  }, [ready, scene, palette.dark, addExtras]);

  // TomTom flow raster, proxied by our server (204 without a key).
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !ready) return;
    const sync = () => {
      if (!map.isStyleLoaded()) return;
      const has = map.getLayer("tomtom-flow");
      if (showLive && !has) {
        if (!map.getSource("tomtom-flow")) {
          map.addSource("tomtom-flow", { type: "raster", tiles: [`${window.location.origin}/api/tomtom/flow-tiles/{z}/{x}/{y}`], tileSize: 256 });
        }
        map.addLayer({ id: "tomtom-flow", type: "raster", source: "tomtom-flow", paint: { "raster-opacity": 0.85 } }, "buildings-3d");
      } else if (!showLive && has) {
        map.removeLayer("tomtom-flow");
      }
    };
    sync();
    map.on("style.load", sync);
    return () => {
      map.off("style.load", sync);
    };
  }, [showLive, ready]);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !ready) return;
    addExtras();
    map.on("style.load", addExtras);
    return () => {
      map.off("style.load", addExtras);
    };
  }, [ready, addExtras]);

  // One overlay per map instance, added on load. It goes away with the map (and its GL
  // context); removing it separately under React's dev double-mount re-attaches the same
  // context and deck.gl refuses it.
  const onLoad = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    const overlay = new MapLibreOverlay({ interleaved: true, layers: [] });
    map.addControl(overlay);
    overlayRef.current = overlay;
    setReady(true);
  }, []);

  return (
    <Map
      ref={mapRef}
      initialViewState={{ longitude: fallbackCenter[0], latitude: fallbackCenter[1], zoom: 15.5, pitch: 0, bearing: 0 }}
      mapStyle={palette.dark ? DARK_STYLE : LIGHT_STYLE}
      maxPitch={78}
      onLoad={onLoad}
      style={{ width: "100%", height: "100%" }}
      attributionControl={{ compact: true }}
    />
  );
}

