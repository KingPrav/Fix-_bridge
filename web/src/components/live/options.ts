// Scenario options, shared by the server page (search params) and the client panels.
import type { ClosureType, WorkZoneScenario } from "@/lib/traffic/types";

export type DayType = WorkZoneScenario["dayType"];

export const CLOSURES: { value: ClosureType; label: string; hint: string }[] = [
  { value: "none", label: "None", hint: "All lanes open" },
  { value: "shoulder", label: "Shoulder", hint: "Shoulder closed, lanes open" },
  { value: "one-lane", label: "One lane", hint: "One travel lane closed" },
  { value: "half-width", label: "Half width", hint: "Half the deck closed" },
  { value: "full", label: "Full", hint: "Bridge closed, all traffic on the detour" },
];

export const DAYS: { value: DayType; label: string }[] = [
  { value: "weekday", label: "Weekday" },
  { value: "saturday", label: "Saturday" },
  { value: "sunday", label: "Sunday" },
];

