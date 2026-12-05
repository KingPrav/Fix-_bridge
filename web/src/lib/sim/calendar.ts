// Quarter calendar: 13 weeks of Mon-Fri work days, holidays from fixed calendar rules,
// and the weather replay (a past year's NOAA storm events mapped onto the same month/day).
import type { Day, DayState, StormIn } from "./types";

const DAY_MS = 86_400_000;

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return toIso(new Date(parseIso(iso).getTime() + n * DAY_MS));
}

/** n-th weekday (0 = Sun .. 6 = Sat) of a month; n = -1 for the last. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1));
    const offset = (weekday - first.getUTCDay() + 7) % 7;
    return toIso(new Date(Date.UTC(year, month - 1, 1 + offset + (n - 1) * 7)));
  }
  const last = new Date(Date.UTC(year, month, 0));
  const offset = (last.getUTCDay() - weekday + 7) % 7;
  return toIso(new Date(Date.UTC(year, month - 1, last.getUTCDate() - offset)));
}

/** Fixed-date holiday moved to Friday (Saturday) or Monday (Sunday). */
function observed(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day));
  const wd = d.getUTCDay();
  if (wd === 6) return toIso(new Date(d.getTime() - DAY_MS));
  if (wd === 0) return toIso(new Date(d.getTime() + DAY_MS));
  return toIso(d);
}

export interface Holiday {
  date: string;
  name: string;
  counties: number[] | null; // null = statewide
}

const SUFFOLK = 25;

/** Federal and Massachusetts holidays by calendar rule. Source label in the UI: "Calendar rule". */
export function holidays(year: number): Holiday[] {
  const evac = new Date(Date.UTC(year, 2, 17)).getUTCDay();
  return [
    { date: observed(year, 1, 1), name: "New Year's Day (observed)", counties: null },
    { date: observed(year + 1, 1, 1), name: "New Year's Day (observed)", counties: null },
    { date: nthWeekday(year, 1, 1, 3), name: "Martin Luther King Jr. Day", counties: null },
    { date: nthWeekday(year, 2, 1, 3), name: "Presidents' Day", counties: null },
    // Suffolk County only; when it falls on a Sunday it is kept on the Monday.
    { date: evac === 0 ? `${year}-03-18` : `${year}-03-17`, name: "Evacuation Day (Suffolk County)", counties: [SUFFOLK] },
    { date: nthWeekday(year, 4, 1, 3), name: "Patriots' Day", counties: null },
    { date: nthWeekday(year, 5, 1, -1), name: "Memorial Day", counties: null },
    { date: observed(year, 6, 19), name: "Juneteenth", counties: null },
    { date: observed(year, 7, 4), name: "Independence Day", counties: null },
    { date: nthWeekday(year, 9, 1, 1), name: "Labor Day", counties: null },
    { date: nthWeekday(year, 10, 1, 2), name: "Indigenous Peoples' Day", counties: null },
    { date: observed(year, 11, 11), name: "Veterans Day", counties: null },
    { date: nthWeekday(year, 11, 4, 4), name: "Thanksgiving", counties: null },
    { date: observed(year, 12, 25), name: "Christmas Day", counties: null },
  ];
}

/** Worst state wins. */
const SEVERITY: DayState[] = ["workable", "cold", "wet", "snow", "flood"];

export function stormState(type: string): DayState | null {
  const t = type.toLowerCase();
  if (t.includes("flood")) return "flood";
  if (t === "heavy rain") return "wet";
  if (t === "heavy snow" || t === "winter storm" || t === "blizzard" || t === "ice storm") return "snow";
  if (t === "winter weather") return "wet";
  if (t.includes("cold") || t.includes("freeze")) return "cold";
  if (t === "high wind" || t === "tropical storm") return "wet";
  return null; // strong wind and thunderstorm wind: shown on the map, no effect on work
}

const md = (m: number, d: number) => m * 100 + d;

export function buildDays(quarterStart: string, weatherYear: number, storms: StormIn[]): Day[] {
  const start = parseIso(quarterStart);
  const yearsSpanned = new Set<number>();
  const days: Day[] = [];
  for (let w = 0; w < 13; w++) {
    for (let wd = 0; wd < 5; wd++) {
      const d = new Date(start.getTime() + (w * 7 + wd) * DAY_MS);
      yearsSpanned.add(d.getUTCFullYear());
      days.push({
        date: toIso(d),
        week: w,
        weekday: wd + 1,
        state: { "01": "workable", "06": "workable" },
        stormIds: [],
        holiday: null,
      });
    }
  }
  const hol = new Map<string, Holiday>();
  for (const y of yearsSpanned) for (const h of holidays(y)) hol.set(h.date, h);
  const replay = storms.filter((s) => s.year === weatherYear);
  for (const day of days) {
    const h = hol.get(day.date);
    if (h) day.holiday = { name: h.name, counties: h.counties };
    const dt = parseIso(day.date);
    const key = md(dt.getUTCMonth() + 1, dt.getUTCDate());
    for (const s of replay) {
      const from = md(s.month, s.day);
      const to = Math.max(from, md(s.endMonth, s.endDay));
      if (key < from || key > to) continue;
      day.stormIds.push(s.id);
      const st = stormState(s.type);
      if (!st) continue;
      for (const dist of s.districts) {
        const k = dist === "01" ? "01" : "06";
        if (SEVERITY.indexOf(st) > SEVERITY.indexOf(day.state[k])) day.state[k] = st;
      }
    }
  }
  return days;
}

/** Ice and snow need a day to clear: the work day after a snow day is at least "wet" (Assumed). */
export function applySnowAftermath(days: Day[]) {
  for (let i = days.length - 1; i > 0; i--) {
    for (const k of ["01", "06"] as const) {
      if (days[i - 1].state[k] === "snow" && days[i].state[k] === "workable") days[i].state[k] = "wet";
    }
  }
}
