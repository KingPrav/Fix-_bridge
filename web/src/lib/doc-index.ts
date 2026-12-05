// Searchable text of every PDF under data/bridges/docs, built offline by
// scripts/ocr-docs.ts into src/generated/. Server-only: reads the file system.
import fs from "node:fs";
import path from "node:path";
import { cacheLife } from "next/cache";
import { bdeptBin, reportsFor } from "./reports";
import {
  TOPICS,
  citationUrl,
  type Box,
  type Citation,
  type DocHit,
  type PageInfo,
  type TopicKey,
  type ViewerDoc,
} from "./doc-topics";

export { citationUrl };
export type { Citation, DocHit, ViewerDoc };

const GENERATED = path.join(process.cwd(), "src", "generated");

type RawLine = [page: number, x: number, y: number, w: number, h: number, text: string, conf?: number];


export interface DocEntry {
  file: string;
  hash: string;
  folder: string;
  source: "Public" | "Simulated";
  bdept: string | null;
  bin: string | null;
  pages: number;
  textPages: number;
  ocrPages: number;
  conf: number | null;
}

export interface DocStats {
  documents: number;
  textPages: number;
  ocrPages: number;
  meanOcrConfidence: number | null;
  lines: number;
  seconds: number;
}

interface Manifest {
  stats: DocStats;
  docs: DocEntry[];
}

interface LoadedDoc {
  entry: DocEntry;
  pages: PageInfo[];
  lines: RawLine[];
  /** Lowercased line text, same order as lines. */
  lower: string[];
}

let manifest: Manifest | null = null;
const docs = new Map<string, LoadedDoc>();

function loadManifest(): Manifest {
  if (manifest) return manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(GENERATED, "doc-index.json"), "utf8")) as Manifest;
  } catch {
    manifest = {
      stats: { documents: 0, textPages: 0, ocrPages: 0, meanOcrConfidence: null, lines: 0, seconds: 0 },
      docs: [],
    };
  }
  return manifest;
}

export function docEntries(): DocEntry[] {
  return loadManifest().docs;
}

export function docStats(): DocStats {
  return loadManifest().stats;
}

export function docEntry(file: string): DocEntry | null {
  return loadManifest().docs.find((d) => d.file === file) ?? null;
}

function loadDoc(entry: DocEntry): LoadedDoc | null {
  const hit = docs.get(entry.file);
  if (hit) return hit;
  // hash is 12 hex chars from our own manifest; never a user-supplied path.
  if (!/^[0-9a-f]{12}$/.test(entry.hash)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(GENERATED, "docs", `${entry.hash}.json`), "utf8")) as {
      pages: PageInfo[];
      lines: RawLine[];
    };
    const doc: LoadedDoc = { entry, pages: raw.pages, lines: raw.lines, lower: raw.lines.map((l) => l[5].toLowerCase()) };
    docs.set(entry.file, doc);
    return doc;
  } catch {
    return null;
  }
}

function hitOf(doc: LoadedDoc, line: RawLine, q: string, box?: Box, snippet?: string): DocHit {
  const [page, x, y, w, h, text, conf] = line;
  return {
    file: doc.entry.file,
    source: doc.entry.source,
    folder: doc.entry.folder,
    page,
    box: box ?? [x, y, w, h],
    snippet: snippet ?? text,
    method: doc.pages[page - 1]?.method ?? (conf == null ? "text" : "ocr"),
    conf: conf ?? null,
    q,
  };
}

// ---------------------------------------------------------------- search

export interface SearchFilter {
  bdept?: string;
  bin?: string;
  folder?: string;
  source?: "Public" | "Simulated";
  limit?: number;
}

export interface SearchResult {
  hits: DocHit[];
  total: number;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every word of the query must appear in the line; exact phrase matches rank first. */
export function searchDocs(query: string, filter: SearchFilter = {}): SearchResult {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 200);
  const words = q.split(" ").filter(Boolean);
  const bdept = filter.bdept?.trim().toUpperCase();
  const bin = filter.bin?.trim().toUpperCase();
  const entries = docEntries().filter(
    (d) =>
      (!bdept || d.bdept === bdept) &&
      (!bin || d.bin === null || d.bin === bin) &&
      (!filter.folder || d.folder === filter.folder) &&
      (!filter.source || d.source === filter.source),
  );
  if (words.length === 0) return { hits: [], total: 0 };
  const res = words.map((w) => new RegExp(`\\b${escapeRe(w)}`));
  const scored: { hit: DocHit; score: number }[] = [];
  for (const entry of entries) {
    const doc = loadDoc(entry);
    if (!doc) continue;
    for (let i = 0; i < doc.lines.length; i++) {
      const t = doc.lower[i];
      if (!words.every((w) => t.includes(w))) continue;
      const score = (t.includes(q) ? 4 : 0) + res.filter((re) => re.test(t)).length - (doc.lines[i][6] != null ? 0.5 : 0);
      scored.push({ hit: hitOf(doc, doc.lines[i], words.length > 1 && t.includes(q) ? q : words[0]), score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.hit.file.localeCompare(b.hit.file) || a.hit.page - b.hit.page);
  return { hits: scored.slice(0, filter.limit ?? 100).map((s) => s.hit), total: scored.length };
}

// ---------------------------------------------------------------- citations

const DEFECT = /\b(spall|crack|corro|rust|section loss|delaminat|efflorescence|leak|torn|undermin|erosion|exposed|failed|frozen|tipped|missing|damage|deteriorat|scal|pothole|debris|clogged|heav|impact|settle)/gi;
/** Element topics: a row about another element as well is a weaker citation. */
const ELEMENT_TOPICS: TopicKey[] = [
  "joint", "bearing", "railing", "coating", "wearing", "drainage", "scour",
  "channel", "culvert", "pier", "abutment", "beam", "deck",
];
const compile = (key: TopicKey) => TOPICS[key].terms.map((t) => new RegExp(`\\b(?:${t})`, "i"));
const ELEMENT_RES = ELEMENT_TOPICS.map((k) => [k, compile(k)] as const);

const URGENT = /\b(severe|critical|immediate|asap|poor)\b/i;

interface Row {
  page: number;
  text: string;
  box: Box;
  conf: number | null;
  first: RawLine;
  /** Number of text cells on the row; 1 for prose. */
  cells: number;
}

/** Table cells on the same baseline become one row, so "58 | DECK | 4 | POOR" cites as a unit. */
function rowsOf(doc: LoadedDoc): Row[] {
  const out: Row[] = [];
  let cur: RawLine[] = [];
  const flush = () => {
    if (!cur.length) return;
    const sorted = [...cur].sort((a, b) => a[1] - b[1]);
    const x0 = Math.min(...sorted.map((l) => l[1]));
    const y0 = Math.min(...sorted.map((l) => l[2]));
    const x1 = Math.max(...sorted.map((l) => l[1] + l[3]));
    const y1 = Math.max(...sorted.map((l) => l[2] + l[4]));
    const confs = sorted.map((l) => l[6]).filter((c): c is number => c != null);
    out.push({
      page: sorted[0][0],
      text: sorted.map((l) => l[5]).join("  "),
      box: [x0, y0, x1 - x0, y1 - y0],
      conf: confs.length ? Math.round(confs.reduce((s, c) => s + c, 0) / confs.length) : null,
      first: sorted[0],
      cells: sorted.length,
    });
    cur = [];
  };
  for (const l of doc.lines) {
    const prev = cur[0];
    if (prev && (prev[0] !== l[0] || Math.abs(prev[2] - l[2]) > Math.max(prev[4], l[4]) * 0.5)) flush();
    cur.push(l);
  }
  flush();
  return out;
}

/** A prose sentence that wraps onto the next line(s) is cited whole (up to two more lines). Not table rows. */
function withContinuation(rows: Row[], row: Row): { box: Box; text: string } {
  const [bx, y0, w, h] = row.box;
  let x0 = bx;
  let x1 = x0 + w;
  let y1 = y0 + h;
  let text = row.text;
  let i = rows.indexOf(row);
  if (row.cells > 1 || text.length < 60) return { box: row.box, text };
  for (let extra = 0; extra < 2 && !/[.:;]\s*$/.test(text); extra++) {
    const next = rows[++i];
    if (!next || next.page !== row.page || next.cells > 1) break;
    const gap = next.box[1] - y1;
    if (gap < -0.002 || gap > row.box[3] * 1.2 || Math.abs(next.box[0] - x0) > 0.03) break;
    text += " " + next.text;
    x0 = Math.min(x0, next.box[0]);
    x1 = Math.max(x1, next.box[0] + next.box[2]);
    y1 = next.box[1] + next.box[3];
  }
  return { box: [x0, y0, x1 - x0, y1 - y0], text };
}

const KIND_LABEL: Record<string, string> = {
  routine: "Routine inspection",
  special: "Special inspection",
  "post-flood": "Post-flood inspection",
  prior: "Prior inspection",
  scanned: "Scanned inspection",
  other: "Report",
};

function reportLabel(kind: string, date: string | null): string {
  return `${KIND_LABEL[kind] ?? "Report"}${date ? `, ${date}` : ""}`;
}

/**
 * The best passage in this bridge's reports for each topic. Prefers the newest
 * report, text-layer pages over OCR, and lines that describe a defect over
 * table headers. Topics with no matching passage are left out.
 */
export function citationsFor(
  bridge: { id: string },
  topics: readonly TopicKey[],
): Partial<Record<TopicKey, Citation>> {
  if (!bdeptBin(bridge.id)) return {};
  const reports = reportsFor(bridge.id);
  const loaded = reports
    .map((r, rank) => {
      const entry = docEntry(r.file);
      const doc = entry ? loadDoc(entry) : null;
      return doc ? { doc, rank, r, rows: rowsOf(doc) } : null;
    })
    .filter((d) => d != null);
  const out: Partial<Record<TopicKey, Citation>> = {};
  for (const key of topics) {
    const topic = TOPICS[key];
    const res = compile(key);
    const others = ELEMENT_RES.filter(([k]) => k !== key);
    const all = "all" in topic && topic.all;
    let best: { score: number; row: Row; d: (typeof loaded)[number] } | null = null;
    for (const d of loaded) {
      for (const row of d.rows) {
        const matched = res.filter((re) => re.test(row.text)).length;
        if (matched === 0 || (all && matched < res.length)) continue;
        if (/^\s*severity:/i.test(row.text)) continue; // the legend under the deficiency table
        const defects = new Set((row.text.match(DEFECT) ?? []).map((m) => m.toLowerCase())).size;
        let score = matched * 3 + Math.min(defects, 3) * 2 + (URGENT.test(row.text) ? 1 : 0);
        score -= 3 * others.filter(([, rs]) => rs.some((re) => re.test(row.text))).length;
        if (row.text.length < 12) score -= 2;
        if (/^\s*\[?photo\b/i.test(row.text)) score -= 1;
        if (row.conf != null) score -= 1.5;
        if (d.r.kind === "prior") score -= 1;
        score -= d.rank * 0.5;
        if (!best || score > best.score) best = { score, row, d };
      }
    }
    if (!best) continue;
    const { row, d } = best;
    // Mark the words that actually matched, so the viewer highlights them on the page.
    const term = res.map((re) => row.text.match(re)?.[0]).find((m) => m && m.length > 2) ?? topic.q;
    const { box, text } = withContinuation(d.rows, row);
    const hit = hitOf(d.doc, row.first, term.toLowerCase(), box, text);
    hit.conf = row.conf;
    out[key] = { ...hit, label: reportLabel(d.r.kind, d.r.date), url: citationUrl(hit) };
  }
  return out;
}

// ---------------------------------------------------------------- cached reads for pages

export async function getDocSearch(query: string, filter: SearchFilter) {
  "use cache";
  cacheLife("max");
  return searchDocs(query, filter);
}

export async function getDocFacets() {
  "use cache";
  cacheLife("max");
  const entries = docEntries();
  const folders = [...new Set(entries.map((d) => d.folder))].sort();
  const bdepts = [...new Set(entries.map((d) => d.bdept).filter((b): b is string => b != null))].sort();
  return { folders, bdepts, stats: docStats(), docs: entries };
}


export async function getViewerDoc(file: string): Promise<ViewerDoc | null> {
  "use cache";
  cacheLife("max");
  const entry = docEntry(file);
  const doc = entry ? loadDoc(entry) : null;
  if (!entry || !doc) return null;
  const lines: ViewerDoc["lines"] = doc.pages.map(() => []);
  for (const [page, x, y, w, h, text, conf] of doc.lines) {
    lines[page - 1]?.push(conf == null ? [x, y, w, h, text] : [x, y, w, h, text, conf]);
  }
  return { file: entry.file, source: entry.source, folder: entry.folder, pages: doc.pages, lines };
}
