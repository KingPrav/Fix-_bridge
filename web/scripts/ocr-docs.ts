// Builds the searchable text index for every PDF under data/bridges/docs.
// Pages with a text layer are read with pdfjs (positions included); pages with
// almost no text (scans, photo sheets) are rendered with @napi-rs/canvas and
// OCR'd with tesseract.js using the offline English data from
// @tesseract.js-data/eng. No network, no Python.
//
// Run from web/: npm run ocr   (Node >= 23 type stripping)
// Output (contract: src/lib/doc-index.ts):
//   src/generated/doc-index.json          manifest, one entry per document
//   src/generated/docs/<hash>.json        lines: [page, x, y, w, h, text, conf?]
//     bbox is normalised 0-1 with the origin at the page's top-left corner.
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createWorker, type Worker } from "tesseract.js";
import { allReports, DOCS_ROOT } from "../src/lib/reports.ts";

const require = createRequire(import.meta.url);
const WEB = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(WEB, "src/generated/docs");
const MANIFEST = path.join(WEB, "src/generated/doc-index.json");
const PDFJS_DIR = path.dirname(require.resolve("pdfjs-dist/package.json"));
const ENG = require("@tesseract.js-data/eng") as { langPath: string; gzip: boolean };

/** Pages with fewer printable characters than this are treated as images. */
const MIN_TEXT_CHARS = 40;
/** OCR render resolution (PDF points are 1/72 in). */
const OCR_DPI = 300;
/** Keep OCR lines at or above this mean word confidence; photos produce noise below it. */
const MIN_LINE_CONF = 45;

type Line = [page: number, x: number, y: number, w: number, h: number, text: string, conf?: number];

interface PageInfo {
  n: number;
  method: "text" | "ocr";
  /** Mean OCR word confidence, 0-100 (OCR pages only). */
  conf?: number;
}

interface ManifestEntry {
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

const r4 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

const SIM_RE = /^([A-Z]-\d{2}-\d{3})_([A-Z0-9]{3})_/i;
const BDEPT_RE = /(?:^|_)([A-Z]-\d{2}-\d{3})(?=_|\.pdf$)/i;
function keyOf(name: string): { bdept: string | null; bin: string | null } {
  const sim = name.match(SIM_RE);
  if (sim) return { bdept: sim[1].toUpperCase(), bin: sim[2].toUpperCase() };
  const m = name.match(BDEPT_RE);
  return { bdept: m ? m[1].toUpperCase() : null, bin: null };
}

// ---------------------------------------------------------------- text layer

interface Item {
  str: string;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  base: number;
  h: number;
}

/** Groups text items into visual lines; splits a line at wide gaps so table columns stay separate. */
function textLines(items: Item[], n: number): Line[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => a.base - b.base || a.x0 - b.x0);
  const rows: Item[][] = [];
  for (const it of sorted) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].base - it.base) <= Math.max(row[0].h, it.h) * 0.45) row.push(it);
    else rows.push([it]);
  }
  const out: Line[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x0 - b.x0);
    let seg: Item[] = [];
    const flush = () => {
      if (!seg.length) return;
      let text = "";
      for (let i = 0; i < seg.length; i++) {
        const gap = i ? seg[i].x0 - seg[i - 1].x1 : 0;
        text += (i && gap > seg[i].h * 0.05 && !text.endsWith(" ") ? " " : "") + seg[i].str;
      }
      text = clean(text);
      if (text) {
        const x0 = Math.min(...seg.map((s) => s.x0));
        const x1 = Math.max(...seg.map((s) => s.x1));
        const top = Math.min(...seg.map((s) => s.top));
        const bottom = Math.max(...seg.map((s) => s.bottom));
        out.push([n, r4(x0), r4(top), r4(x1 - x0), r4(bottom - top), text]);
      }
      seg = [];
    };
    for (const it of row) {
      const prev = seg.at(-1);
      if (prev && it.x0 - prev.x1 > Math.max(prev.h, it.h) * 2.5) flush();
      seg.push(it);
    }
    flush();
  }
  return out;
}

async function readTextLayer(page: pdfjs.PDFPageProxy, n: number): Promise<{ lines: Line[]; chars: number }> {
  const vp = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items: Item[] = [];
  let chars = 0;
  for (const raw of content.items) {
    if (!("str" in raw) || !raw.str) continue;
    chars += raw.str.replace(/\s/g, "").length;
    const [, , c, d, e, f] = raw.transform as number[];
    const fh = Math.hypot(c, d) || raw.height || 10;
    // Rectangle in PDF space: baseline minus descent to ascent; convert handles page rotation.
    const [x0, y0] = vp.convertToViewportPoint(e, f - fh * 0.22) as number[];
    const [x1, y1] = vp.convertToViewportPoint(e + raw.width, f + fh * 0.88) as number[];
    const left = Math.min(x0, x1) / vp.width;
    const right = Math.max(x0, x1) / vp.width;
    const top = Math.min(y0, y1) / vp.height;
    const bottom = Math.max(y0, y1) / vp.height;
    items.push({ str: raw.str, x0: left, x1: right, top, bottom, base: bottom, h: bottom - top });
  }
  return { lines: textLines(items, n), chars };
}

// ---------------------------------------------------------------- OCR

let worker: Worker | null = null;
async function ocrWorker(): Promise<Worker> {
  if (!worker) {
    worker = await createWorker("eng", 1, {
      langPath: ENG.langPath,
      gzip: ENG.gzip,
      cacheMethod: "none",
    });
  }
  return worker;
}

async function ocrPage(page: pdfjs.PDFPageProxy, n: number): Promise<{ lines: Line[]; conf: number }> {
  const vp = page.getViewport({ scale: OCR_DPI / 72 });
  const w = Math.ceil(vp.width);
  const h = Math.ceil(vp.height);
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    canvasContext: ctx as unknown as CanvasRenderingContext2D,
    viewport: vp,
  }).promise;
  const png = await canvas.encode("png");
  const tw = await ocrWorker();
  const { data } = await tw.recognize(png, {}, { blocks: true, text: false });
  const lines: Line[] = [];
  let confSum = 0;
  let confN = 0;
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const words = line.words.filter((wd) => wd.text.trim());
        if (!words.length) continue;
        const text = clean(words.map((wd) => wd.text).join(" "));
        const conf = words.reduce((s, wd) => s + wd.confidence, 0) / words.length;
        // Drop noise from photos and rules: low confidence or no letters/digits at all.
        if (conf < MIN_LINE_CONF || !/[A-Za-z0-9]{2}/.test(text)) continue;
        for (const wd of words) {
          confSum += wd.confidence;
          confN++;
        }
        const { x0, y0, x1, y1 } = line.bbox;
        lines.push([n, r4(x0 / w), r4(y0 / h), r4((x1 - x0) / w), r4((y1 - y0) / h), text, Math.round(conf)]);
      }
    }
  }
  return { lines, conf: confN ? confSum / confN : 0 };
}

// ---------------------------------------------------------------- main

async function processDoc(rel: string) {
  const data = new Uint8Array(fs.readFileSync(path.join(DOCS_ROOT, rel)));
  const task = pdfjs.getDocument({
    data,
    standardFontDataUrl: path.join(PDFJS_DIR, "standard_fonts") + path.sep,
    cMapUrl: path.join(PDFJS_DIR, "cmaps") + path.sep,
    cMapPacked: true,
    wasmUrl: path.join(PDFJS_DIR, "wasm") + path.sep,
    iccUrl: path.join(PDFJS_DIR, "iccs") + path.sep,
    verbosity: 0,
  });
  const doc = await task.promise;
  const pages: PageInfo[] = [];
  const lines: Line[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tl = await readTextLayer(page, n);
    if (tl.chars >= MIN_TEXT_CHARS) {
      pages.push({ n, method: "text" });
      lines.push(...tl.lines);
    } else {
      const o = await ocrPage(page, n);
      pages.push({ n, method: "ocr", conf: Math.round(o.conf * 10) / 10 });
      lines.push(...o.lines);
    }
    page.cleanup();
  }
  await task.destroy();
  return { pages, lines };
}

async function main() {
  const t0 = performance.now();
  // Optional filter (substring of the relative path): a dry run that prints and writes nothing.
  const only = process.argv[2];
  const reports = allReports()
    .filter((r) => !only || r.file.includes(only))
    .sort((a, b) => a.file.localeCompare(b.file));
  if (only) {
    for (const r of reports) {
      const { pages, lines } = await processDoc(r.file);
      console.log(r.file, JSON.stringify(pages));
      for (const l of lines.slice(0, 30)) console.log(JSON.stringify(l));
    }
    await worker?.terminate();
    return;
  }
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const manifest: ManifestEntry[] = [];
  let textPages = 0;
  let ocrPages = 0;
  let ocrConfSum = 0;
  let lineCount = 0;
  for (const r of reports) {
    const t = performance.now();
    const { pages, lines } = await processDoc(r.file);
    const hash = crypto.createHash("sha1").update(r.file).digest("hex").slice(0, 12);
    const ocr = pages.filter((p) => p.method === "ocr");
    const conf = ocr.length ? ocr.reduce((s, p) => s + (p.conf ?? 0), 0) / ocr.length : null;
    fs.writeFileSync(path.join(OUT_DIR, `${hash}.json`), JSON.stringify({ file: r.file, pages, lines }));
    const name = r.file.split("/")[1];
    manifest.push({
      file: r.file,
      hash,
      folder: r.file.split("/")[0],
      source: r.source,
      ...keyOf(name),
      pages: pages.length,
      textPages: pages.length - ocr.length,
      ocrPages: ocr.length,
      conf: conf == null ? null : Math.round(conf * 10) / 10,
    });
    textPages += pages.length - ocr.length;
    ocrPages += ocr.length;
    ocrConfSum += ocr.reduce((s, p) => s + (p.conf ?? 0), 0);
    lineCount += lines.length;
    console.log(
      `${r.file}: ${pages.length} pages (${ocr.length} OCR${conf != null ? `, ${conf.toFixed(1)}%` : ""}), ` +
        `${lines.length} lines, ${((performance.now() - t) / 1000).toFixed(1)}s`,
    );
  }
  await worker?.terminate();
  const stats = {
    documents: manifest.length,
    textPages,
    ocrPages,
    meanOcrConfidence: ocrPages ? Math.round((ocrConfSum / ocrPages) * 10) / 10 : null,
    lines: lineCount,
    seconds: Math.round((performance.now() - t0) / 100) / 10,
  };
  fs.writeFileSync(MANIFEST, JSON.stringify({ stats, docs: manifest }));
  console.log(JSON.stringify(stats));
}

await main();
