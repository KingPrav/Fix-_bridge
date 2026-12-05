// CSV of every approval record (newest first), for the records officer.
import { connection } from "next/server";
import { allApprovals } from "@/lib/approvals/store";

const COLS = [
  "id",
  "created_at",
  "subject_type",
  "subject_id",
  "subject_hash",
  "decision",
  "ref_id",
  "signer_name",
  "signer_title",
  "pe_number",
  "signer_email",
  "comment",
  "signature_method",
  "signature_svg",
  "intent_text",
  "consent_given",
  "prev_hash",
  "record_hash",
] as const;

function cell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // keep spreadsheets from running formulas
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(): Promise<Response> {
  await connection();
  const rows = allApprovals();
  const csv = [COLS.join(","), ...rows.map((r) => COLS.map((c) => cell(r[c])).join(","))].join("\r\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bridgewatch-approvals.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
