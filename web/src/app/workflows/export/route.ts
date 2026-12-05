// CSV of the delegated plan from the default dispatch run (Simulated): one row per crew job.
import { getDefaultRun } from "@/lib/workflows/dispatch";
import { getSimInput } from "@/lib/sim/load";
import { DECIDING_LABEL } from "@/lib/workflows/dispatch-types";
import { STATUS_LABEL } from "@/lib/workflows/view";

function cell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  // Quote everything; neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const HEADER = ["bridge_id", "br_dept_no", "town", "job_id", "job", "workflow_step", "crew", "start", "end", "status", "decided_by", "reason", "provenance"];

export async function GET(): Promise<Response> {
  const [run, input] = await Promise.all([getDefaultRun(), getSimInput()]);
  const bridges = new Map(input.bridges.map((b) => [b.id, b]));
  const lines = [HEADER.map(cell).join(",")];
  const jobs = [...run.jobs].sort((a, b) => (a.startDay ?? 999) - (b.startDay ?? 999) || a.id.localeCompare(b.id));
  for (const j of jobs) {
    const b = bridges.get(j.bridgeId);
    lines.push(
      [
        j.bridgeId,
        b?.bdept,
        b?.town,
        j.id,
        j.workType,
        j.stepId,
        j.crew,
        j.startDay != null ? run.days[j.startDay].date : "",
        j.endDay != null ? run.days[j.endDay].date : "",
        STATUS_LABEL[j.status],
        DECIDING_LABEL[j.decidedBy],
        j.status === "done" ? (j.binding[0] ?? "") : (j.whyNot[j.whyNot.length - 1] ?? ""),
        ["Simulated", j.simulated ? "Simulated work order" : "", j.assumed ? "Assumed hours" : ""].filter(Boolean).join("; "),
      ]
        .map(cell)
        .join(","),
    );
  }
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bridgewatch-delegated-plan-${run.params.quarterStart}.csv"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
