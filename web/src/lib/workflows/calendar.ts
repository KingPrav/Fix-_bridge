// Date arithmetic on ISO yyyy-mm-dd strings (UTC, no time zones) and the
// MassDOT holiday work moratorium.
//
// Holiday rule (docs/research/01-traffic-events.md, from MassDOT Engineering
// Directive E-04-002 and the yearly holiday travel advisories): no scheduled
// work or lane closures on weekends, on a holiday, or the day before and after
// it; Thanksgiving is blocked Tuesday to the following Monday. Massachusetts
// adds Patriots' Day statewide, and Evacuation Day (17 Mar) and Bunker Hill Day
// (17 Jun) in Suffolk County (MGL c.4 §7 cl.18). This is a model of MassDOT
// practice, so the UI labels it Assumed.

const MS_DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function isoOf(y: number, m: number, d: number): string {
  return toIso(new Date(Date.UTC(y, m - 1, d)));
}

export function addDays(iso: string, days: number): string {
  return toIso(new Date(toDate(iso).getTime() + days * MS_DAY));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / MS_DAY);
}

export function maxIso(...dates: (string | null | undefined)[]): string {
  return dates.filter((d): d is string => !!d).reduce((a, b) => (a > b ? a : b));
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekday(iso: string): number {
  return toDate(iso).getUTCDay();
}

/** "Jan 4, 2027". */
export function formatDay(iso: string | null | undefined): string {
  if (!iso) return "N/A";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** "Apr 1 to Apr 7, 2027" (or across years, both with the year). */
export function formatRange(start: string, end: string): string {
  const [ys] = start.split("-");
  const [ye] = end.split("-");
  const s = formatDay(start);
  return ys === ye ? `${s.replace(`, ${ys}`, "")} to ${formatDay(end)}` : `${s} to ${formatDay(end)}`;
}

// ------------------------------------------------------------------ holidays

function nthWeekday(year: number, month: number, dow: number, n: number): string {
  const first = toDate(isoOf(year, month, 1));
  const offset = (dow - first.getUTCDay() + 7) % 7;
  return isoOf(year, month, 1 + offset + (n - 1) * 7);
}

function lastWeekday(year: number, month: number, dow: number): string {
  const last = toDate(isoOf(year, month + 1, 0));
  const offset = (last.getUTCDay() - dow + 7) % 7;
  return toIso(new Date(last.getTime() - offset * MS_DAY));
}

/** Federal observed-date rule: Saturday -> Friday, Sunday -> Monday. */
function observed(iso: string): string {
  const d = weekday(iso);
  return d === 6 ? addDays(iso, -1) : d === 0 ? addDays(iso, 1) : iso;
}

/** Sunday -> Monday only (Suffolk County days). */
function mondayIfSunday(iso: string): string {
  return weekday(iso) === 0 ? addDays(iso, 1) : iso;
}

export interface Holiday {
  date: string;
  name: string;
}

export function holidays(year: number, suffolk: boolean): Holiday[] {
  const list: Holiday[] = [
    { date: observed(isoOf(year, 1, 1)), name: "New Year's Day" },
    { date: nthWeekday(year, 1, 1, 3), name: "Martin Luther King Jr. Day" },
    { date: nthWeekday(year, 2, 1, 3), name: "Presidents' Day" },
    { date: nthWeekday(year, 4, 1, 3), name: "Patriots' Day" },
    { date: lastWeekday(year, 5, 1), name: "Memorial Day" },
    { date: observed(isoOf(year, 6, 19)), name: "Juneteenth" },
    { date: observed(isoOf(year, 7, 4)), name: "Independence Day" },
    { date: nthWeekday(year, 9, 1, 1), name: "Labor Day" },
    { date: nthWeekday(year, 10, 1, 2), name: "Columbus Day" },
    { date: observed(isoOf(year, 11, 11)), name: "Veterans Day" },
    { date: nthWeekday(year, 11, 4, 4), name: "Thanksgiving" },
    { date: observed(isoOf(year, 12, 25)), name: "Christmas Day" },
  ];
  if (suffolk) {
    list.push({ date: mondayIfSunday(isoOf(year, 3, 17)), name: "Evacuation Day (Suffolk County)" });
    list.push({ date: mondayIfSunday(isoOf(year, 6, 17)), name: "Bunker Hill Day (Suffolk County)" });
  }
  return list.sort((a, b) => (a.date < b.date ? -1 : 1));
}

const blockCache = new Map<string, Map<string, Holiday>>();

/** Blocked day -> the holiday that blocks it, for the years around `year`. */
function holidayBlocks(year: number, suffolk: boolean): Map<string, Holiday> {
  const key = `${year}-${suffolk}`;
  const hit = blockCache.get(key);
  if (hit) return hit;
  const out = new Map<string, Holiday>();
  for (const y of [year - 1, year, year + 1]) {
    for (const h of holidays(y, suffolk)) {
      // Thanksgiving: Tuesday to Sunday (work resumes Monday 5 am). Others: day before, of and after.
      const span = h.name === "Thanksgiving" ? [-2, -1, 0, 1, 2, 3] : [-1, 0, 1];
      for (const i of span) if (!out.has(addDays(h.date, i))) out.set(addDays(h.date, i), h);
    }
  }
  blockCache.set(key, out);
  return out;
}

/** The holiday whose MassDOT moratorium covers this day, if any. */
export function holidayBlock(iso: string, suffolk: boolean): Holiday | null {
  return holidayBlocks(Number(iso.slice(0, 4)), suffolk).get(iso) ?? null;
}

export function isWorkday(iso: string, suffolk: boolean): boolean {
  const d = weekday(iso);
  return d !== 0 && d !== 6 && holidayBlock(iso, suffolk) == null;
}

export function nextWorkday(iso: string, suffolk: boolean): string {
  let d = iso;
  for (let i = 0; i < 30 && !isWorkday(d, suffolk); i++) d = addDays(d, 1);
  return d;
}

/** Start + n-1 further workdays. Returns the end date and the holidays whose blocks were skipped. */
export function workWindow(
  start: string,
  workdays: number,
  suffolk: boolean,
): { start: string; end: string; skipped: Holiday[] } {
  const s = nextWorkday(start, suffolk);
  const skipped = new Map<string, Holiday>();
  const note = (d: string) => {
    const h = holidayBlock(d, suffolk);
    if (h) skipped.set(h.date, h);
  };
  for (let d = start; d < s; d = addDays(d, 1)) note(d);
  let end = s;
  let count = 1;
  while (count < workdays) {
    end = addDays(end, 1);
    note(end);
    if (isWorkday(end, suffolk)) count++;
  }
  return { start: s, end, skipped: [...skipped.values()] };
}

// ------------------------------------------------------------------ seasons

const MONTH_INDEX: Record<string, number> = Object.fromEntries(MONTHS.map((m, i) => [m.toLowerCase(), i + 1]));

/** Parses "No deck concrete or joint work Dec 1 - Mar 31" into month/day bounds. */
export function parseSeasonRange(text: string): { from: [number, number]; to: [number, number] } | null {
  const m = text.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})\s*[-–]\s*([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})/);
  if (!m) return null;
  const fm = MONTH_INDEX[m[1].toLowerCase()];
  const tm = MONTH_INDEX[m[3].toLowerCase()];
  if (!fm || !tm) return null;
  return { from: [fm, Number(m[2])], to: [tm, Number(m[4])] };
}

/** If `iso` falls inside a season that wraps the year end (e.g. Dec 1 - Mar 31), the first day after it. */
export function endOfBlackout(iso: string, range: { from: [number, number]; to: [number, number] }): string | null {
  const y = Number(iso.slice(0, 4));
  const md = iso.slice(5);
  const f = `${String(range.from[0]).padStart(2, "0")}-${String(range.from[1]).padStart(2, "0")}`;
  const t = `${String(range.to[0]).padStart(2, "0")}-${String(range.to[1]).padStart(2, "0")}`;
  const wraps = f > t;
  const inside = wraps ? md >= f || md <= t : md >= f && md <= t;
  if (!inside) return null;
  const endYear = wraps && md >= f ? y + 1 : y;
  return addDays(isoOf(endYear, range.to[0], range.to[1]), 1);
}
