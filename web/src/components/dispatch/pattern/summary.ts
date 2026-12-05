// Deterministic plain-language summary of a dispatch run's decision pattern.
// Every sentence is built from the numbers in the contract; nothing is generated.
import { DECIDING_LABEL, type DecisionPattern } from "@/lib/workflows/dispatch-types";

export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
export const fmt1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US");
export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Signed difference against the baseline run, or null when there is nothing to compare. */
export function diff(current: number, base: number | undefined, digits = 0): string | null {
  if (base == null) return null;
  const d = current - base;
  const r = digits === 0 ? Math.round(d) : Math.round(d * 10 ** digits) / 10 ** digits;
  if (r === 0) return "±0";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toLocaleString("en-US")}`;
}

export interface SummaryLine {
  key: string;
  text: string;
  /** Same sentence's headline figure in the baseline run, already phrased. */
  delta: string | null;
}

/** Short sentences in a crew supervisor's words. Lines with no data are dropped. */
export function summarise(p: DecisionPattern, base?: DecisionPattern): SummaryLine[] {
  const s = p.summary;
  const b = base?.summary;
  const crews = p.matrix.crews.length;
  const out: SummaryLine[] = [];

  out.push({
    key: "delegated",
    text: `${fmt(s.jobsDelegated)} of ${fmt(s.jobsTotal)} jobs got a crew; ${fmt(s.jobsDone)} were finished in the quarter.`,
    delta: b ? `${diff(s.jobsDelegated, b.jobsDelegated)} delegated, ${diff(s.jobsDone, b.jobsDone)} finished` : null,
  });

  if (s.skillDeclineJobs > 0) {
    out.push({
      key: "skill",
      text: `Contractors took ${pct(s.skillDeclineToContractor, s.skillDeclineJobs)}% of the jobs an in-house crew turned down for skill (${fmt(s.skillDeclineToContractor)} of ${fmt(s.skillDeclineJobs)}).`,
      delta: b ? `${diff(pct(s.skillDeclineToContractor, s.skillDeclineJobs), pct(b.skillDeclineToContractor, b.skillDeclineJobs))} pts` : null,
    });
  }

  if (s.winterJobs > 0) {
    const toContractor = s.winterToContractor > 0 ? ` and ${fmt(s.winterToContractor)} to a contractor` : "";
    out.push({
      key: "winter",
      text: `The winter limit pushed ${fmt(s.winterToApril)} jobs to April${toContractor}.`,
      delta: b ? `${diff(s.winterToApril, b.winterToApril)} to April` : null,
    });
  }

  if (s.bookedToCrossDistrict > 0) {
    out.push({
      key: "booked",
      text: `When the home crews were booked, ${fmt(s.bookedToCrossDistrict)} jobs went to a crew from the other district.`,
      delta: b ? diff(s.bookedToCrossDistrict, b.bookedToCrossDistrict) : null,
    });
  }

  if (crews > 0) {
    out.push({
      key: "parallel",
      text: `On an average work day ${fmt1(s.meanActive)} of ${crews} crews were working at the same time; the busiest day had ${fmt(s.peakActive)}.`,
      delta: b ? `${diff(s.meanActive, b.meanActive, 1)} on an average day` : null,
    });
  }

  if (s.crewDays > 0) {
    out.push({
      key: "idle",
      text: `Crews sat idle for ${fmt(s.idleCrewDays)} of ${fmt(s.crewDays)} crew-days (${pct(s.idleCrewDays, s.crewDays)}%).`,
      delta: b ? `${diff(s.idleCrewDays, b.idleCrewDays)} crew-days` : null,
    });
  }

  if (s.topRule) {
    out.push({
      key: "top",
      text: `The rule that settled the most jobs: ${DECIDING_LABEL[s.topRule].toLowerCase()} (${fmt(s.topRuleJobs)} jobs).`,
      delta: b && b.topRule === s.topRule ? diff(s.topRuleJobs, b.topRuleJobs) : b?.topRule ? `was ${DECIDING_LABEL[b.topRule].toLowerCase()}` : null,
    });
  }

  out.push({
    key: "contention",
    text:
      s.contentionEvents > 0
        ? `${fmt(s.contentionEvents)} times two jobs wanted the same crew hours, closure, corridor or contractor pool in one round; the decision layer picked one.`
        : "No two jobs competed for the same crew, closure or corridor in a round.",
    delta: b ? diff(s.contentionEvents, b.contentionEvents) : null,
  });

  return out;
}
