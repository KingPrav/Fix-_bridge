// Shared (client-safe) contract for document citations: topic dictionary, hit
// and citation shapes, and the viewer URL. The index itself lives in doc-index.ts.

export type DocMethod = "text" | "ocr";

/** Normalised to the page, 0-1, origin top-left. */
export type Box = [x: number, y: number, w: number, h: number];

export interface DocHit {
  file: string;
  source: "Public" | "Simulated";
  folder: string;
  page: number;
  box: Box;
  snippet: string;
  method: DocMethod;
  /** OCR line confidence, 0-100; null on text-layer lines. */
  conf: number | null;
  /** The term to mark on the page. */
  q: string;
}

export interface Citation extends DocHit {
  /** Short report name, e.g. "Routine inspection, 2023-07-25". */
  label: string;
  url: string;
}

export interface Topic {
  /** Words/phrases that make a line relevant (regex sources, case-insensitive). */
  terms: string[];
  /** The term marked in the viewer. */
  q: string;
  /** Every term must match (NBI items: the number and the component). */
  all?: boolean;
}

/**
 * Element names, NBI items and condition words. Order matters for topicOf():
 * specific parts (joint, bearing, railing, coating) come before the general ones (deck, beam).
 */
export const TOPICS = {
  joint: { terms: ["joints?", "expansion", "joint seal"], q: "joint" },
  bearing: { terms: ["bearings?", "masonry plate"], q: "bearing" },
  railing: { terms: ["railings?", "parapet", "bridge rail", "guardrail", "barrier"], q: "rail" },
  coating: { terms: ["paint", "coating", "corro\\w*", "rust\\w*"], q: "corro" },
  wearing: { terms: ["wearing surface", "bituminous", "pothole", "overlay"], q: "wearing surface" },
  drainage: { terms: ["drain\\w*", "scuppers?", "debris", "clogged"], q: "drain" },
  scour: { terms: ["scour", "undermin\\w*", "footing exposed"], q: "scour" },
  channel: { terms: ["channel", "erosion", "embankment"], q: "channel" },
  culvert: { terms: ["culvert"], q: "culvert" },
  pier: { terms: ["piers?", "pier cap", "columns?"], q: "pier" },
  abutment: { terms: ["abutments?", "wingwalls?", "backwall"], q: "abutment" },
  beam: { terms: ["beams?", "girders?", "stringers?", "flanges?", "webs?", "superstructure"], q: "beam" },
  deck: { terms: ["deck", "slab", "soffit"], q: "deck" },
  substructure: { terms: ["substructure"], q: "substructure" },
  posting: { terms: ["posted", "posting", "load limit", "weight limit", "\\d+\\s*tons?"], q: "post" },
  closed: { terms: ["closed", "closure"], q: "closed" },
  shoring: { terms: ["shoring", "temporary support", "temporary structure"], q: "shoring" },
  item58: { terms: ["\\b58\\b", "deck"], q: "58", all: true },
  item59: { terms: ["\\b59\\b", "superstructure"], q: "59", all: true },
  item60: { terms: ["\\b60\\b", "substructure"], q: "60", all: true },
  item61: { terms: ["\\b61\\b", "channel"], q: "61", all: true },
  item67: { terms: ["\\b67\\b", "structural eval\\w*|load rating"], q: "67", all: true },
  spall: { terms: ["spall\\w*"], q: "spall" },
  delamination: { terms: ["delaminat\\w*"], q: "delamin" },
  sectionLoss: { terms: ["section loss"], q: "section loss" },
  efflorescence: { terms: ["efflorescence"], q: "efflorescence" },
  cracking: { terms: ["crack\\w*"], q: "crack" },
  ratings: { terms: ["condition ratings?", "poor condition", "serious condition", "\\bpoor\\b"], q: "condition" },
} satisfies Record<string, Topic>;

export type TopicKey = keyof typeof TOPICS;
export const TOPIC_KEYS = Object.keys(TOPICS) as TopicKey[];

/** Keywords that pick a topic from free text (element names, evidence labels, work items). */
const TOPIC_RULES: [RegExp, TopicKey][] = [
  [/joint/i, "joint"],
  [/bearing/i, "bearing"],
  [/rail|parapet|barrier/i, "railing"],
  [/coating|paint/i, "coating"],
  [/wearing surface|overlay/i, "wearing"],
  [/drain|flush|scupper/i, "drainage"],
  [/scour/i, "scour"],
  [/channel/i, "channel"],
  [/culvert/i, "culvert"],
  [/pier|column|pile|bent/i, "pier"],
  [/abutment|wingwall|wall/i, "abutment"],
  [/girder|beam|stringer|truss|arch|floor ?beam|superstructure/i, "beam"],
  [/deck|slab/i, "deck"],
  [/substructure/i, "substructure"],
  [/structural evaluation|item 67/i, "item67"],
  [/posted|posting|load limit/i, "posting"],
  [/closed/i, "closed"],
  [/shoring|temporary/i, "shoring"],
  [/spall/i, "spall"],
  [/delaminat/i, "delamination"],
  [/section loss/i, "sectionLoss"],
  [/efflorescence/i, "efflorescence"],
  [/rated poor|lowest rating|rating dropped/i, "ratings"],
];

export function topicOf(text: string): TopicKey | null {
  return TOPIC_RULES.find(([re]) => re.test(text))?.[1] ?? null;
}

/** /documents/view?file=<rel>&page=N&box=x,y,w,h&q=<term> */
export function citationUrl(hit: Pick<DocHit, "file" | "page"> & Partial<Pick<DocHit, "box" | "q">>): string {
  const p = new URLSearchParams({ file: hit.file, page: String(hit.page) });
  if (hit.box) p.set("box", hit.box.map((v) => v.toFixed(4)).join(","));
  if (hit.q) p.set("q", hit.q);
  return `/documents/view?${p.toString()}`;
}

export interface PageInfo {
  n: number;
  method: DocMethod;
  /** Mean OCR word confidence, 0-100 (OCR pages only). */
  conf?: number;
}

export interface ViewerDoc {
  file: string;
  source: "Public" | "Simulated";
  folder: string;
  pages: PageInfo[];
  /** Per page (index = page - 1): [x, y, w, h, text, conf?]. */
  lines: [number, number, number, number, string, number?][][];
}
