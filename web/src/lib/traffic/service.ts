// Assembles a WorkZoneScenario: NBI geometry + model + TomTom when a key is set.
// Server only.
import { getBridgeGeometry } from "./geometry";
import { buildZone, scenario, type DayType, type DetourOverride } from "./model";
import { bearingNear, detourRoute, flowSegment, tomtomKey, TomTomError } from "./tomtom";
import type { ClosureType, LiveFlow, Route, WorkZoneScenario } from "./types";

export async function buildScenario(id: string, closure: ClosureType, dayType: DayType): Promise<WorkZoneScenario | null> {
  const bridge = getBridgeGeometry(id);
  if (!bridge) return null;
  const zone = buildZone(bridge, closure);
  const liveNotes: string[] = [];
  let live: LiveFlow | null = null;
  let liveStatus: WorkZoneScenario["liveStatus"] = tomtomKey() ? "on" : "no-key";
  let routes: Route[] | null = null;
  let override: DetourOverride | undefined;

  if (liveStatus === "on") {
    try {
      live = await flowSegment(bridge.center);
      bridge.bearing = bearingNear(live.coords, bridge.center);
      if (bridge.bearing != null) {
        const d = await detourRoute(bridge.center, bridge.bearing, { lengthM: bridge.lengthM, segment: live.coords });
        routes = [d.main, d.detour];
        override = {
          extraKm: d.detour.lengthKm - d.main.lengthKm,
          extraMin: d.detour.travelMin - d.main.travelMin,
          source: "Live · TomTom",
        };
        if (d.mainMissM > 100) liveNotes.push(`TomTom's normal route passes ${Math.round(d.mainMissM)} m from the bridge point, so it may not use this bridge (for example a ramp or the road underneath); check the detour on the map.`);
      } else {
        liveNotes.push("TomTom returned no road geometry at the bridge; detour from NBI Item 19 instead.");
      }
    } catch (e) {
      liveStatus = "error";
      live = null;
      liveNotes.push(`Live data unavailable (${e instanceof TomTomError ? e.message : "TomTom error"}); model uses NBI only.`);
    }
  } else {
    liveNotes.push("Live data is off (no TomTom key). Detour is NBI Item 19 length only; no detour road geometry is drawn.");
  }

  const result = scenario(bridge, zone, dayType, override);

  if (!routes) {
    const fromItem19 = bridge.traffic?.detourKm != null;
    const lengthKm = (bridge.lengthM ?? 0) / 1000;
    routes = [
      { id: "main", coords: [bridge.center], lengthKm, travelMin: (lengthKm / 50) * 60, source: "NBI", geometryKnown: false },
      {
        id: "detour",
        coords: [bridge.center],
        lengthKm: result.detourKm,
        travelMin: result.threshold.detourAddedMin,
        source: fromItem19 ? "NBI" : "Assumed",
        geometryKnown: false,
      },
    ];
  }

  result.threshold.notes.unshift(...liveNotes);
  return {
    bridge,
    zone,
    dayType,
    hours: result.hours,
    routes,
    threshold: result.threshold,
    live,
    liveStatus,
    assumptions: result.assumptions,
    computedAt: new Date().toISOString(),
  };
}
