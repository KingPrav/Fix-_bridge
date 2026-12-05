# 11 · Work zone 3D: map, parametric bridge model and traffic

Research note for route `/live/[id]` (planning only, nothing built yet). Researched 2026-12-05.
Scope: a traffic-ops view of one Massachusetts bridge. It has a pitched 3D map, a bridge model generated from NBI items, a work zone (closed lanes, cones, barriers), animated traffic over the bridge and along the detour, and a threshold verdict.

Installed versions, read from `web/node_modules` on 2026-12-05: maplibre-gl 6.21.0, react-map-gl 8.1.3, @deck.gl/* 9.4.2 (core, layers, geo-layers, mesh-layers, mapbox, extensions), @luma.gl/core and engine 9.4.2. MapLibre 6.21.0 was released on 4 Dec 2026 ([releases](https://github.com/maplibre/maplibre-gl-js/releases)). deck.gl 9.4 came out on 5 Sep 2026 and is expected to be the last v9 release ([What's new](https://deck.gl/docs/whats-new)).

> Labelling rule: every vehicle, queue and flow colour that we generate is a model output and must read "Modelled flow" in the UI. Only TomTom data, when it is fetched, may read "Live · TomTom · <time>". Values taken from `simulated_*` tables keep the "Simulated" label.

---

## Summary

1. **Map: MapLibre 6 with an OpenFreeMap style, hillshade and fill-extrusion buildings, on a flat ground plane.** deck.gl layers are not draped over MapLibre terrain, so we do not turn terrain on by default. The bridge deck and approach ramps get their elevation from our own geometry.
2. **Overlay: deck.gl in interleaved mode.** We use `MapLibreOverlay` from `@deck.gl/maplibre`, which deck.gl 9.4 recommends for MapLibre v4.5.1, v5 and v6. In our build `MapboxOverlay` did not draw under MapLibre 6.21, and creating it through `useControl` broke under React's dev double-mount ("WebGL context already attached"). We add one overlay in the map's `load` handler instead, and call `map.triggerRepaint()` after each animation frame's `setProps`, because interleaved layers only draw inside MapLibre's render pass.
3. **Bridge: `SimpleMeshLayer` instancing a unit cube and a unit cone,** one 4x4 matrix per element, in a metre frame centred on the bridge (`coordinateSystem: 'meter-offsets'`). That is one draw call per mesh type, lit by `LightingEffect`, with no glTF to ship.
4. **Traffic: `TripsLayer` with a three-step speed-ratio ramp** (steel blue → slate → safety orange) and a text legend. Vehicles come from a seeded RNG, so the scene is the same on every load.
5. **Live flow is optional.** TomTom raster flow tiles and Flow Segment Data go through a Next.js route handler so the key stays on the server.
6. **Reduced motion:** with `prefers-reduced-motion: reduce`, `flyTo` jumps and the trips freeze at a representative frame.

---

## 1. MapLibre 3D basemap

### Camera
- `maxPitch` defaults to 60 and accepts 0–180 in v6. `centerClampedToGround` (default `true`) must be `false` to keep the camera above ground past 90°. The `pitch` docs warn that values above 60° are "experimental" ([MapOptions](https://maplibre.org/maplibre-gl-js/docs/API/type-aliases/MapOptions/)). We cap at **70°**. That is enough to read deck height against water without the horizon artefacts seen at steeper angles.
- Entry animation: `map.flyTo({center, zoom: 16.5, pitch: 60, bearing: <along the bridge axis>})`. Bearing comes from the route on the bridge, or from the approach polyline when there is one.

### Terrain and hillshade
- A `raster-dem` source accepts `encoding: "terrarium" | "mapbox" | "custom"` (default `mapbox`), plus `tileSize` (default 512) and `maxzoom` ([sources spec](https://maplibre.org/maplibre-style-spec/sources/)).
- **Keyless AWS Terrain Tiles:** `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, with `encoding: "terrarium"`, `tileSize: 256` and `maxzoom: 15`. The bucket `elevation-tiles-prod` (us-east-1) is open with no sign-in ([AWS registry](https://registry.opendata.aws/terrain-tiles/)). Tiles stop at z15 ([Tilezen use-service](https://github.com/tilezen/joerd/blob/master/docs/use-service.md)), and pixels decode as `(R*256 + G + B/256) − 32768` metres ([Tilezen formats](https://github.com/tilezen/joerd/blob/master/docs/formats.md)). A sample MA tile returned HTTP 200 `image/png` on 2026-12-05. US attribution: "3DEP (formerly NED) … courtesy of the U.S. Geological Survey" ([Tilezen attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)).
- **Alternative:** Mapterhorn, the source used in the official MapLibre 3D terrain example (`https://tiles.mapterhorn.com/tilejson.json`) ([example](https://maplibre.org/maplibre-gl-js/docs/examples/3d-terrain/)). It is open terrain at 10 m country-wide for the USA and 1 m in parts ([mapterhorn.com](https://mapterhorn.com/)). The example uses separate sources for terrain and hillshade "to improve render quality".
- **Hillshade:** a `hillshade` layer on its own `raster-dem` source gives relief cues with no 3D terrain mesh ([example](https://maplibre.org/maplibre-gl-js/docs/examples/3d-terrain/)).
- **Caveat that drives our design:** deck.gl's MapLibre docs say "deck.gl layers are not draped over MapLibre terrain". Only the camera target elevation is synced ([MapLibreOverlay overview](https://deck.gl/docs/api-reference/maplibre/overview)). The `@deck.gl/mapbox` docs say the same: data at z=0 is drawn "at the sea level and not aligned with the terrain surface" ([mapbox overview](https://deck.gl/docs/api-reference/mapbox/overview)). With terrain on, our deck would float or sink by the local ground height. **Default: hillshade plus a flat ground plane.** The bridge deck sits at its own height above that plane, approach ramps slope down to z=0, and a terrain toggle is left out of v1.

### Buildings
- OpenFreeMap styles are keyless: `https://tiles.openfreemap.org/styles/{liberty|positron|bright|dark|fiord}` ([quick start](https://openfreemap.org/quick_start/)). All five returned HTTP 200 on 2026-12-05. The credit shown is "OpenFreeMap © OpenMapTiles Data from OpenStreetMap".
- The OpenMapTiles `building` layer has `render_height`, `render_min_height`, `colour` and `hide_3d` ([schema](https://openmaptiles.org/schema/)). The MapLibre 3D buildings example extrudes it from z15, filters `hide_3d != true`, and ramps height in from 0 at z15 to `render_height` at z16 ([example](https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/)).
- The `liberty` style already ships a `building-3d` layer on source-layer `building` (checked in the style JSON). For `positron`/`dark` we add our own `fill-extrusion` with neutral greys, so buildings never compete with the accent colour.

### Sky and fog
The style-root `sky` object has `sky-color` (default `#88C6FC`), `horizon-color`, `fog-color`, `fog-ground-blend` (0.5), `horizon-fog-blend` (0.8), `sky-horizon-blend` (0.8) and `atmosphere-blend` (0.8). All are interpolatable and supported in GL JS since 4.5.0. `fog-color` applies only with 3D terrain ([sky spec](https://maplibre.org/maplibre-style-spec/sky/)). Since terrain is off by default, we set a pale neutral `sky-color`/`horizon-color` for the pitched horizon and skip fog.

---

## 2. deck.gl on MapLibre

### Overlay wiring
- Interleaved mode renders deck layers into MapLibre's WebGL2 context, so they depth-sort with fill-extrusion buildings and can sit under labels via `beforeId` ([using with MapLibre](https://deck.gl/docs/developer-guide/base-maps/using-with-maplibre)).
- Pattern from the deck.gl docs: a `DeckGLOverlay` component calls `useControl(() => new MapboxOverlay(props))`, then `overlay.setProps(props)` on every render, and returns `null` ([MapboxOverlay](https://deck.gl/docs/api-reference/mapbox/mapbox-overlay)). With MapLibre, import `Map, useControl` from `react-map-gl/maplibre` ([useControl](https://visgl.github.io/react-map-gl/docs/api-reference/maplibre/use-control)).
- `@deck.gl/mapbox` lists maplibre-gl v3+ as supporting interleaved mode ([mapbox overview](https://deck.gl/docs/api-reference/mapbox/overview)). deck.gl 9.4 added `@deck.gl/maplibre` (forked from the mapbox module) for MapLibre v4–v6 ([What's new](https://deck.gl/docs/whats-new)). `MapLibreOverlay` has the same constraints: `interleaved` is fixed at construction, only one interleaved overlay is allowed per map, and `viewState`/`controller` props can't be passed ([MapLibreOverlay overview](https://deck.gl/docs/api-reference/maplibre/overview)).
- Since 9.3, interleaved overlays render layers in groups by `beforeId`, which turns on cross-layer extensions by default ([What's new](https://deck.gl/docs/whats-new)).

### Layers we use
| Layer | Use here | Key props (source) |
|---|---|---|
| `TripsLayer` | vehicles on the bridge and the detour | `currentTime`, `trailLength` (default 120), `fadeTrail` (default true), `getTimestamps`. Timestamps are float32, so store seconds from a local epoch, not Unix time ([TripsLayer](https://deck.gl/docs/api-reference/geo-layers/trips-layer)) |
| `PathLayer` + `PathStyleExtension` | detour route, closed-lane hatching, taper lines | `new PathStyleExtension({dash: true, dashMode: 'path'})`, `getDashArray: [dash, gap]`, `dashJustified`. `offset: true` with `getOffset` shifts a path sideways by stroke widths, which is useful for per-lane lines from one centreline ([PathStyleExtension](https://deck.gl/docs/api-reference/extensions/path-style-extension)) |
| `SimpleMeshLayer` | the whole bridge, cones, barriers | `mesh`, `getPosition`, `getOrientation` `[pitch, yaw, roll]` in degrees, `getScale`, `getTranslation` (m), `getTransformMatrix` (4x4 column-major, overrides the other three), `getColor`, `material` ([SimpleMeshLayer](https://deck.gl/docs/api-reference/mesh-layers/simple-mesh-layer)) |
| `ScenegraphLayer` | not used in v1 | instanced glTF with `_animations` and `_lighting: 'pbr'`. Needs a model file plus loaders.gl ([ScenegraphLayer](https://deck.gl/docs/api-reference/mesh-layers/scenegraph-layer)) |

- **Local metre frame:** `coordinateSystem: 'meter-offsets'` with `coordinateOrigin: [lon, lat, 0]` takes positions as metres east, north and up from the origin. The approximation is very precise at city scale ([coordinate systems](https://deck.gl/docs/developer-guide/coordinate-systems)). The origin is the bridge centroid (`LAT_016`/`LONG_017`).
- **Meshes:** `@luma.gl/engine` 9.4 exports `CubeGeometry`, `ConeGeometry`, `CylinderGeometry` and `TruncatedConeGeometry` (checked in `node_modules`).
- **Lighting:** `LightingEffect` takes one `AmbientLight` plus `DirectionalLight`s. Shadows are experimental (`_shadow: true` on the light, `shadowEnabled` per layer) ([LightingEffect](https://deck.gl/docs/api-reference/core/lighting-effect)). We pass it through the overlay's `effects` prop and leave shadows off.

### Three.js custom layer (option considered)
MapLibre's `CustomLayerInterface` (`type: 'custom'`, `renderingMode: '3d'` to share the depth buffer, `onAdd`, `render(gl, options)`) gives raw GL access with the map's matrix. Under terrain, an experimental `renderToTerrainTile` drapes the output onto terrain tiles ([CustomLayerInterface](https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/)). The MapLibre examples include three.js models on globe and Mercator, three.js shadows, 3D Tiles and babylon.js. The globe example pins MapLibre 6.12.0 and the shadow example pins three 0.169.0 ([examples search](https://maplibre.org/maplibre-gl-js/docs/examples/)).

---

## 3. Parametric bridge model from NBI items

### Item definitions (FHWA *Recording and Coding Guide*, 1995)
Local copy: `data/bridges/rules/PUBLIC_massdot_inspection_handbook/fhwa_nbi_coding_guide_1995.pdf`. Page numbers below are the printed ones. Public copy: [in.gov PDF](https://www.in.gov/dot/div/contracts/standards/bridge_inspection/pubs/1995%20Recording%20and%20Coding%20Guide%20for%20the%20Structural%20Inventory%20and%20Appraisal%20of%20the%20Nations%20Bridges.pdf).

| Item (column) | Definition (paraphrased) | Model use |
|---|---|---|
| 49 `STRUCTURE_LEN_MT_049` (p.28) | length of roadway supported on the structure, back of backwall to back of backwall | deck length L |
| 52 `DECK_WIDTH_MT_052` (p.33) | out-to-out deck width. For through structures it is the clear width between superstructure members | deck slab width |
| 51 `ROADWAY_WIDTH_MT_051` (p.32) | most restrictive curb-to-curb or rail-to-rail width | parapet inner faces; (52 − 51)/2 = parapet plus sidewalk width per side |
| 28A `TRAFFIC_LANES_ON_028A` (p.14) | full-width lanes carried, regardless of direction | lane count; lane width = 51 / 28A |
| 45 / 46 `MAIN_UNIT_SPANS_045`, `APPR_SPANS_046` (p.26) | spans in the main unit, and approach spans | pier count = 45 + 46 − 1 |
| 48 `MAX_SPAN_LEN_MT_048` (p.27) | maximum span along the centreline (c/c bearings or clear) | main span. Remaining length is split evenly across the other spans |
| 34 `DEGREES_SKEW_034` (p.19) | angle between pier centreline and the normal to roadway centreline; 99 = major variation | rotate piers and abutments in plan. Treat 99 as 0 and flag it |
| 43A `STRUCTURE_KIND_043A` (p.24) | 1 concrete, 2 concrete continuous, 3 steel, 4 steel continuous, 5/6 prestressed, 7 timber, 8 masonry, 9 aluminium/iron, 0 other | material colour (neutral greys and browns only) |
| 43B `STRUCTURE_TYPE_043B` (p.25) | 01 slab, 02 stringer/multi-beam or girder, 03 girder and floorbeam, 04 tee beam, 05/06 box beam (multiple / single or spread), 07 frame, 08 orthotropic, 09/10 truss deck/thru, 11/12 arch deck/thru, 13 suspension, 14 stayed girder, 15–17 movable lift/bascule/swing, 18 tunnel, 19 culvert, 21 segmental box, 22 channel beam, 00 other | picks the superstructure generator |
| 10 `MIN_VERT_CLR_010` (p.6) | minimum vertical clearance over the inventory route, 9999 = no restriction | portal height for through trusses and arches |
| 54B `VERT_CLR_UND_054B` (p.33) | clearance from the road or rail beneath to the underside of the superstructure | deck soffit height above ground. If 0 or water, use a default (6 m) and label it "Assumed" |

### Generator rules (v1)
- **All types:** deck slab, two parapets, abutments at both ends, piers or bents at span breaks, approach ramps at 4% grade down to z=0.
- **01 slab / 04 tee / 05–06 box / 21 segmental / 22 channel:** a thick slab, plus stems or a box under it for 04–06.
- **02 / 03 / 08 / 14:** n girders = max(4, round(52 / 2.4)), spaced evenly. For 03, add floorbeams every 5 m.
- **09–10 truss:** top and bottom chords, verticals and diagonals at panel length ≈ span/8. Through trusses (10) sit above the deck at the Item 10 height.
- **11–12 arch:** the rib is approximated by about 16 boxes along a parabola. Spandrel posts for a deck arch; hangers for a through arch.
- **13 suspension, 15–17 movable:** v1 draws a girder bridge and adds the text "Simplified model". These are rare in our 200-bridge set and not worth bespoke geometry yet.
- **19 culvert / 18 tunnel:** a box under an at-grade road, with no piers.

### Rendering options compared
| Option | Pros | Cons |
|---|---|---|
| (a) three.js custom layer | full scene graph, any geometry, shadows ([CustomLayerInterface](https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/)) | second 3D library (~150 kB+), manual matrix sync with the map, picking and lighting separate from deck, GL state shared by hand |
| (b) `SolidPolygonLayer` extrusions | simple for footprints | extrusion is vertical only (`getElevation`). Tilted or under-deck shapes need experimental `_full3d` ([SolidPolygonLayer](https://deck.gl/docs/api-reference/layers/solid-polygon-layer)), so no diagonals, ramps or soffits |
| (c) `SimpleMeshLayer` with a unit cube and cone | per-instance 4x4 `getTransformMatrix` covers any box at any angle ([SimpleMeshLayer](https://deck.gl/docs/api-reference/mesh-layers/simple-mesh-layer)). Same lights, picking and depth as the rest of deck | everything is boxes, so curves are segmented |

**Pick: (c).** Every element (deck slab, parapets, girders, piers and bents, abutments, approach ramps, arch-rib segments, truss chords and diagonals, barriers, cones) is one instance of a unit cube or unit cone. Each instance gets a 4x4 matrix (translate · rotateZ(skew/bearing) · rotateX(grade) · scale) in the bridge's local metre frame. That gives two `SimpleMeshLayer`s and so two instanced draw calls, lit by `LightingEffect`. A large truss is a few hundred instances, which is cheap at 60 fps, and there are no glTF assets to ship. The geometry is a pure function `buildBridge(nbiRow) → Instance[]` that can be unit-tested without WebGL.

---

## 4. Traffic visualisation

### Prior art
- **TomTom flow colours** (`relative0`): green ≥ 0.75 of free flow, amber 0.35–0.75, orange 0.15–0.35, red < 0.15, and a separate "road closed" style with dashes ([raster flow tiles](https://docs.tomtom.com/traffic-api/documentation/traffic-flow/raster-flow-tiles)).
- **Google traffic layer:** green means no delays, orange medium, red delays, and darker red is slower ([Google Maps Help](https://support.google.com/maps/answer/3092439?hl=en&co=GENIE.Platform%3DDesktop)).
- **Kepler.gl trips:** LineStrings with a 4th timestamp coordinate, a trail-length slider, and colour by attribute ([Kepler trip layer](https://docs.kepler.gl/docs/user-guides/c-types-of-layers/k-trip)). The same model as deck's `TripsLayer`.

### Our ramp
These red-to-green ramps all rely on hue, and our UI rules allow only one "needs attention" accent. We use three bins of speed ratio v/v_free:

| Bin | Ratio | Colour | vs positron land `#F2F3F0` | vs positron water `#C2C8CA` |
|---|---|---|---|---|
| Free flow | ≥ 0.75 | steel blue `#2F6690` | 5.5:1 | 3.6:1 |
| Slowed | 0.40–0.75 | slate `#5B6573` | 5.3:1 | 3.5:1 |
| Congested | < 0.40 | safety orange `#C2410C` (accent) | 4.7:1 | 3.1:1 |

Ratios were computed with the WCAG relative-luminance formula. Each colour clears the 3:1 non-text minimum against adjacent colours ([WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)). The three colours are close in luminance to each other (1.04–1.18:1), so hue alone separates them. Congested trails are therefore also drawn wider, the legend always carries the bin names and ratios as text, and the bridge tooltip states the speed in words. Breakpoints are close to TomTom's 0.75 and 0.35 so a later live overlay reads the same way. The dark basemap needs a lighter variant of each colour, checked separately.

### Vehicle generation
- **Seeded RNG:** mulberry32, with the seed derived from `STRUCTURE_NUMBER_008` plus the scenario, so a reload gives the same cars ([mulberry32 notes](https://gist.github.com/tommyettinger/46a874533244883189143505d203312c); [TC39 seeded random proposal](https://tc39.es/proposal-seeded-random)).
- **Count:** vehicles on screen ∝ modelled vehicles per hour, served on the bridge (open lanes × lane capacity, capped at demand) and diverted to the detour. Demand comes from the ADT model in note 01. One rendered car stands for k vehicles, with k shown in the legend ("1 car = 20 veh/h").
- **Paths:** the bridge path is built from lane offsets (`PathStyleExtension` `getOffset`), and the detour from the detour polyline. Timestamps are `t0 + distance / speed`, where speed is drawn from the bin. Times are stored as seconds from 0 to keep float32 precision ([TripsLayer](https://deck.gl/docs/api-reference/geo-layers/trips-layer)).
- **Labels:** "Modelled flow" by default. Only when TomTom data was fetched do we show "Live · TomTom · 14:05".

---

## 5. TomTom Traffic Flow (optional live layer)

- **Raster flow tiles:** `https://api.tomtom.com/traffic/map/4/tile/flow/{style}/{z}/{x}/{y}.png?key=…`. Styles are `absolute`, `relative`, `relative0`, `relative0-dark`, `relative-delay` and `reduced-sensitivity` (`relative0` or `relative0-dark` recommended). Zoom runs 0–22, `tileSize` is 256 or 512, and `thickness` 1–20 is invalid with `relative0*` (400) ([raster flow tiles](https://docs.tomtom.com/traffic-api/documentation/traffic-flow/raster-flow-tiles)).
- **Flow Segment Data:** `https://api.tomtom.com/traffic/services/4/flowSegmentData/{style}/{zoom}/json?key=…&point=lat,lon&unit=mph`. It returns `frc`, `currentSpeed`, `freeFlowSpeed`, `currentTravelTime`, `freeFlowTravelTime`, `confidence` (0–1), `roadClosure` and segment `coordinates`. The response is sent with `Cache-Control: public, max-age=0` ([Flow Segment Data](https://docs.tomtom.com/traffic-api/documentation/traffic-flow/flow-segment-data)). One call at the bridge point gives the live ratio for the verdict.
- **Key handling:** both APIs take the key as a query parameter, so a direct browser request would expose it. Proxy through `app/api/traffic/tile/[style]/[z]/[x]/[y]/route.ts` and `app/api/traffic/segment/route.ts`. The key lives in `process.env.TOMTOM_API_KEY`. Validate `z/x/y` and `style` against an allow-list, clamp the bbox to Massachusetts, add a short server-side cache (e.g. 60 s), and return 204 when there is no key so the UI falls back to "Modelled flow".
- **Attribution:** the tiles page gives no tile-specific attribution rule beyond TomTom's copyright line, and the full licence terms didn't render for automated reading ([terms](https://docs.tomtom.com/legal/terms-and-conditions)). Show "© TomTom" in the map attribution whenever the layer is on, and check the terms before deploying. The licence also bars using TomTom Traffic for traffic-law enforcement ([third-party product terms 2025-03](https://download.tomtom.com/open/legal/third-party-product-terms-eula-2025-03.pdf)).

---

## 6. Reduced motion

- MapLibre camera animations follow `prefers-reduced-motion` unless `essential: true` is passed ([AnimationOptions](https://maplibre.org/maplibre-gl-js/docs/API/type-aliases/AnimationOptions/)). Leave `essential` unset on the entry `flyTo`. With reduced motion, use `jumpTo` explicitly so behaviour doesn't depend on the library.
- Read the media query with `matchMedia('(prefers-reduced-motion: reduce)')` and listen for changes ([MDN](https://developer.mozilla.org/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion); [web.dev](https://web.dev/articles/prefers-reduced-motion)).
- With reduced motion, do not advance `currentTime`. Render one representative frame with `fadeTrail: false` so queue length is still visible. Animation lasting more than 5 s needs a pause control in all cases ([WCAG 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)), so the play/pause button is always shown.

---

## Decisions

1. MapLibre 6.21 with an OpenFreeMap style (`positron` light, `dark` dark), hillshade from AWS Terrarium tiles, fill-extrusion buildings from z15, and a neutral `sky`. **No 3D terrain in v1**, because deck layers don't follow it.
2. Camera `maxPitch: 70` and a `flyTo` entry along the bridge axis. Reduced motion uses `jumpTo` and a frozen frame.
3. deck.gl interleaved through `@deck.gl/maplibre` `MapLibreOverlay`, added once on map load; deck layers use `beforeId` so translucent "ghost" buildings over the road blend over the model.
4. Bridge, cones and barriers come from `SimpleMeshLayer` × {unit cube, unit cone} with per-instance `getTransformMatrix` in `'meter-offsets'` around the centroid, lit by `LightingEffect`. No glTF, no three.js.
5. Generator keyed on 43B, sized by items 49/52/51/28A/45/46/48/34/10/54B. Missing or 99 values fall back to defaults labelled "Assumed". Suspension and movable bridges are drawn simplified and say so.
6. Traffic: `TripsLayer` plus a dashed `PathLayer` detour, a three-bin ramp (steel blue / slate / safety orange) with text legend, seeded mulberry32, and counts proportional to served and diverted veh/h. Labelled "Modelled flow".
7. TomTom is optional and server-proxied, keyless fallback by default, "© TomTom" when shown, and labelled "Live · TomTom · <time>".

## References

- MapLibre releases: https://github.com/maplibre/maplibre-gl-js/releases
- MapLibre MapOptions: https://maplibre.org/maplibre-gl-js/docs/API/type-aliases/MapOptions/
- MapLibre AnimationOptions: https://maplibre.org/maplibre-gl-js/docs/API/type-aliases/AnimationOptions/
- MapLibre CustomLayerInterface: https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/
- MapLibre examples (3D terrain, 3D buildings, three.js): https://maplibre.org/maplibre-gl-js/docs/examples/3d-terrain/ ; https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/ ; https://maplibre.org/maplibre-gl-js/docs/examples/
- MapLibre style spec, sources and sky: https://maplibre.org/maplibre-style-spec/sources/ ; https://maplibre.org/maplibre-style-spec/sky/
- AWS Terrain Tiles: https://registry.opendata.aws/terrain-tiles/ ; Tilezen docs: https://github.com/tilezen/joerd/tree/master/docs
- Mapterhorn: https://mapterhorn.com/
- OpenFreeMap: https://openfreemap.org/quick_start/ ; OpenMapTiles schema: https://openmaptiles.org/schema/
- deck.gl: What's new https://deck.gl/docs/whats-new ; using with MapLibre https://deck.gl/docs/developer-guide/base-maps/using-with-maplibre ; MapLibreOverlay https://deck.gl/docs/api-reference/maplibre/overview ; mapbox module https://deck.gl/docs/api-reference/mapbox/overview ; MapboxOverlay https://deck.gl/docs/api-reference/mapbox/mapbox-overlay
- deck.gl layers: TripsLayer https://deck.gl/docs/api-reference/geo-layers/trips-layer ; SimpleMeshLayer https://deck.gl/docs/api-reference/mesh-layers/simple-mesh-layer ; ScenegraphLayer https://deck.gl/docs/api-reference/mesh-layers/scenegraph-layer ; SolidPolygonLayer https://deck.gl/docs/api-reference/layers/solid-polygon-layer ; PathStyleExtension https://deck.gl/docs/api-reference/extensions/path-style-extension ; LightingEffect https://deck.gl/docs/api-reference/core/lighting-effect ; coordinate systems https://deck.gl/docs/developer-guide/coordinate-systems
- react-map-gl useControl: https://visgl.github.io/react-map-gl/docs/api-reference/maplibre/use-control
- FHWA (1995) *Recording and Coding Guide for the Structure Inventory and Appraisal of the Nation's Bridges*, items 10, 28, 34, 43, 45, 46, 48, 49, 51, 52, 54. Local copy `data/bridges/rules/PUBLIC_massdot_inspection_handbook/fhwa_nbi_coding_guide_1995.pdf`
- TomTom: raster flow tiles https://docs.tomtom.com/traffic-api/documentation/traffic-flow/raster-flow-tiles ; Flow Segment Data https://docs.tomtom.com/traffic-api/documentation/traffic-flow/flow-segment-data ; terms https://docs.tomtom.com/legal/terms-and-conditions
- Google Maps traffic colours: https://support.google.com/maps/answer/3092439
- Kepler.gl trip layer: https://docs.kepler.gl/docs/user-guides/c-types-of-layers/k-trip
- WCAG 2.2: 1.4.11 https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html ; 2.2.2 https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html
- prefers-reduced-motion: https://developer.mozilla.org/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion ; https://web.dev/articles/prefers-reduced-motion
