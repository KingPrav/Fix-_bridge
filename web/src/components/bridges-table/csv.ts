import { ACTION_BANDS } from "@/lib/actions";
import { conditionLabel } from "@/components/condition-badge";
import type { BridgeRow } from "./row";

const COLUMNS: { header: string; value: (r: BridgeRow) => string | number | undefined }[] = [
  { header: "BR. DEPT. NO.", value: (r) => r.bdept },
  { header: "BIN", value: (r) => r.bin },
  { header: "Structure number (Item 8)", value: (r) => r.id },
  { header: "Town", value: (r) => r.town },
  { header: "Region", value: (r) => r.cluster },
  { header: "Facility carried (Item 7)", value: (r) => r.road },
  { header: "Feature intersected (Item 6A)", value: (r) => r.feature },
  { header: "Good/Fair/Poor", value: (r) => conditionLabel(r.condition) },
  { header: "Deck (Item 58)", value: (r) => r.deck ?? "N" },
  { header: "Superstructure (Item 59)", value: (r) => r.superstructure ?? "N" },
  { header: "Substructure (Item 60)", value: (r) => r.substructure ?? "N" },
  { header: "FHWA action band", value: (r) => ACTION_BANDS[r.band].label },
  { header: "Posting (Item 41)", value: (r) => r.posting ?? "Open" },
  { header: "Scour critical (Item 113 <= 3)", value: (r) => (r.scourCritical ? "Yes" : "No") },
  { header: "Priority % (decision tree)", value: (r) => (r.probability == null ? "" : Math.round(r.probability * 100)) },
  { header: "Meets Priority Review rule", value: (r) => (r.actual == null ? "" : r.actual ? "Yes" : "No") },
  { header: "ADT (Item 29)", value: (r) => r.adt },
  { header: "Year built (Item 27)", value: (r) => r.yearBuilt },
  { header: "Open work orders (Simulated)", value: (r) => r.openWorkOrders },
  { header: "Evidence points", value: (r) => r.score },
];

function cell(v: string | number | undefined): string {
  if (v == null) return "";
  const s = String(v);
  // Quote anything with a delimiter, quote or newline; neutralise spreadsheet formulas.
  const safe = /^[=+\-@]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: BridgeRow[]): string {
  const lines = [COLUMNS.map((c) => cell(c.header)).join(",")];
  for (const r of rows) lines.push(COLUMNS.map((c) => cell(c.value(r))).join(","));
  return lines.join("\r\n") + "\r\n";
}

/** Client-side download of the rows as they are filtered and sorted on screen. */
export function downloadCsv(rows: BridgeRow[], filename: string) {
  const blob = new Blob(["﻿" + toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
