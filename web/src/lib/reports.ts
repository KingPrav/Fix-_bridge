import fs from "node:fs";
import path from "node:path";
import type { InspectionReport } from "./types";

/**
 * Index of the PDFs under data/bridges/docs, matched to bridges by
 * BR. DEPT. NO. (chars 1-6 of STRUCTURE_NUMBER_008, "A-13-025") and BIN
 * (chars 7-9). Simulated file names carry both; public ones carry BDEPT only.
 * Server-only: reads the file system.
 */

export const DOCS_ROOT = path.resolve(
  process.env.BRIDGES_DOCS ?? path.join(process.cwd(), "..", "data", "bridges", "docs"),
);

interface IndexedReport extends InspectionReport {
  bdept: string | null;
  bin: string | null;
}

const BDEPT_RE = /(?:^|_)([A-Z]-\d{2}-\d{3})(?=_|\.pdf$)/i;
// BDEPT_BIN_Town_kind_YYYY-MM-DD[_SCANNED].pdf
const SIM_RE = /^([A-Z]-\d{2}-\d{3})_([A-Z0-9]{3})_.+?_([a-z-]+)_(\d{4}-\d{2}-\d{2})(_SCANNED)?\.pdf$/i;
const KINDS = ["routine", "special", "post-flood"];

function dateFromName(name: string): string | null {
  const full = name.match(/(?:^|_)(\d{4}-\d{2}-\d{2})(?=_|\.pdf$)/);
  if (full) return full[1];
  const ym = name.match(/(?:^|_)(\d{4}-\d{2})(?=_|\.pdf$)/);
  if (ym) return ym[1];
  const y = name.match(/(?:^|_)((?:19|20)\d{2})(?=_|\.pdf$)/);
  return y ? y[1] : null;
}

function kindFromName(name: string): string {
  const lower = name.toLowerCase();
  return KINDS.find((k) => lower.includes(`_${k}_`) || lower.includes(`_${k}.`)) ?? "other";
}

export function reportUrl(rel: string): string {
  return "/api/reports/" + rel.split("/").map(encodeURIComponent).join("/");
}

function parse(folder: string, name: string): IndexedReport {
  const rel = `${folder}/${name}`;
  const source: InspectionReport["source"] = folder.startsWith("SIMULATED") ? "Simulated" : "Public";
  const sim = name.match(SIM_RE);
  let bdept: string | null = null;
  let bin: string | null = null;
  let kind: string;
  let date: string | null;
  if (sim) {
    bdept = sim[1].toUpperCase();
    bin = sim[2].toUpperCase();
    date = sim[4];
    kind = sim[5] ? "scanned" : folder.endsWith("_prior") ? "prior" : sim[3].toLowerCase();
  } else {
    const m = name.match(BDEPT_RE);
    bdept = m ? m[1].toUpperCase() : null;
    date = dateFromName(name);
    kind = kindFromName(name);
  }
  if (folder === "SIMULATED_scanned") kind = "scanned";
  else if (folder === "SIMULATED_inspection_reports_prior") kind = "prior";
  return { file: rel, source, kind, date, url: reportUrl(rel), bdept, bin };
}

let cache: IndexedReport[] | null = null;

function index(): IndexedReport[] {
  if (cache) return cache;
  const out: IndexedReport[] = [];
  let folders: fs.Dirent[] = [];
  try {
    folders = fs.readdirSync(DOCS_ROOT, { withFileTypes: true });
  } catch {
    folders = [];
  }
  for (const dir of folders) {
    if (!dir.isDirectory() || !/^(PUBLIC|SIMULATED)_/.test(dir.name)) continue;
    for (const f of fs.readdirSync(path.join(DOCS_ROOT, dir.name), { withFileTypes: true })) {
      // isFile() is false for symlinks, so links are never indexed.
      if (f.isFile() && f.name.toLowerCase().endsWith(".pdf")) out.push(parse(dir.name, f.name));
    }
  }
  cache = out.sort(newestFirst);
  return cache;
}

function newestFirst(a: InspectionReport, b: InspectionReport): number {
  const ad = a.date ?? "";
  const bd = b.date ?? "";
  if (ad !== bd) return ad < bd ? 1 : -1;
  return a.file.localeCompare(b.file);
}

function strip({ bdept: _b, bin: _n, ...r }: IndexedReport): InspectionReport {
  return r;
}

/** BR. DEPT. NO. and BIN from a STRUCTURE_NUMBER_008 such as "A130250FJMUNNBI". */
export function bdeptBin(id: string): { bdept: string; bin: string } | null {
  const s = id.trim().toUpperCase();
  if (!/^[A-Z]\d{5}[A-Z0-9]{3}/.test(s)) return null;
  return { bdept: `${s[0]}-${s.slice(1, 3)}-${s.slice(3, 6)}`, bin: s.slice(6, 9) };
}

/** Reports for one bridge, newest first. Files with a BIN must match it; BDEPT-only files match on BDEPT. */
export function reportsFor(id: string): InspectionReport[] {
  const key = bdeptBin(id);
  if (!key) return [];
  return index()
    .filter((r) => r.bdept === key.bdept && (r.bin === null || r.bin === key.bin))
    .map(strip);
}

export function allReports(): InspectionReport[] {
  return index().map(strip);
}

/**
 * Validates URL path segments for /api/reports/[...path] and returns the absolute
 * file path to serve, or null. Accepts only a file that is in the index (one
 * PDF directly inside a PUBLIC_/SIMULATED_ folder), whose real path, after
 * resolving symlinks, stays inside the docs root.
 */
export function resolveReportPath(segments: readonly string[] | undefined | null): string | null {
  if (!Array.isArray(segments) || segments.length !== 2) return null;
  for (const seg of segments) {
    if (typeof seg !== "string" || seg.length === 0 || seg.length > 255) return null;
    if (seg === "." || seg === ".." || /[\/\\\0%:]/.test(seg)) return null;
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x1f]/.test(seg)) return null;
  }
  const rel = segments.join("/");
  if (!rel.toLowerCase().endsWith(".pdf")) return null;
  if (!index().some((r) => r.file === rel)) return null;

  const abs = path.resolve(DOCS_ROOT, ...segments);
  if (!abs.startsWith(DOCS_ROOT + path.sep)) return null;
  try {
    const realRoot = fs.realpathSync(DOCS_ROOT);
    const real = fs.realpathSync(abs);
    if (!real.startsWith(realRoot + path.sep)) return null;
    if (!fs.statSync(real).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}
