// Adapter from the document index (getBridgeDetail().citations, built by
// src/lib/doc-index.ts citationsFor) to the workflow citation hook. Maps each
// workflow CitationTopic to doc TopicKeys and `url` to `href`, so a step links
// to the exact PDF page that backs it.
import type { Citation as DocCitation, TopicKey } from "@/lib/doc-topics";
import type { Citation, CitationTopic } from "./types";

const TOPIC_KEYS: Record<CitationTopic, TopicKey[]> = {
  "critical-finding": ["item67", "sectionLoss", "ratings"],
  "load-posting": ["posting"],
  closure: ["closed", "shoring"],
  scour: ["scour", "channel"],
  "inspection-frequency": ["ratings"],
  "report-review": ["ratings", "item58", "item59", "item60"],
  "element-condition": ["deck", "beam", "substructure"],
  treatment: ["joint", "bearing", "deck", "railing", "wearing", "drainage", "beam", "coating", "pier", "abutment"],
  traffic: [],
  crew: [],
  "unit-prices": [],
  schedule: [],
  "close-out": [],
};

/** At most this many passages per step, so a step's sources stay readable. */
const MAX_PER_STEP = 3;

export function citationHook(
  cites: Partial<Record<TopicKey, DocCitation>> | undefined,
): ((topic: CitationTopic) => Citation[]) | undefined {
  if (!cites || Object.keys(cites).length === 0) return undefined;
  return (topic) => {
    const out: Citation[] = [];
    const seen = new Set<string>();
    for (const key of TOPIC_KEYS[topic]) {
      const c = cites[key];
      if (!c || seen.has(c.url)) continue;
      seen.add(c.url);
      out.push({
        label: `${c.label}, p. ${c.page}: "${c.snippet.length > 90 ? `${c.snippet.slice(0, 87)}...` : c.snippet}"`,
        href: c.url,
        simulated: c.source === "Simulated",
      });
      if (out.length >= MAX_PER_STEP) break;
    }
    return out;
  };
}
