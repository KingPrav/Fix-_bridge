import { CitationLink } from "@/components/documents/tags";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { topicOf, type Citation, type TopicKey } from "@/lib/doc-topics";
import type { BridgeSummary } from "@/lib/types";

type Citations = Partial<Record<TopicKey, Citation>>;

const ITEM: Record<string, TopicKey> = { deck: "item58", superstructure: "item59", substructure: "item60" };

/** The report passage behind an evidence line: the NBI item for rating lines, else the topic in the label. */
function citationFor(label: string, bridge: BridgeSummary, citations: Citations): Citation | undefined {
  if (/open non-routine work order/i.test(label)) return undefined; // from the work-order table, not a report
  if (/rated poor|lowest rating/i.test(label)) {
    const parts = (["deck", "superstructure", "substructure"] as const).filter(
      (k) => bridge[k] != null && bridge[k] === bridge.lowestRating,
    );
    const hit = parts.map((k) => citations[ITEM[k]]).find(Boolean);
    return hit ?? citations.ratings;
  }
  if (/rating dropped/i.test(label)) {
    const part = label.match(/\b(deck|superstructure|substructure)\b/i)?.[1].toLowerCase();
    return (part && citations[ITEM[part]]) || citations.ratings;
  }
  if (/structural evaluation/i.test(label)) return citations.item67;
  const topic = topicOf(label);
  return topic ? citations[topic] : undefined;
}

/** Points checklist behind the ranking. Secondary to the decision tree, so no accent here. */
export function EvidenceCard({ bridge, citations = {} }: { bridge: BridgeSummary; citations?: Citations }) {
  const reasons = [...bridge.reasons].sort((a, b) => b.points - a.points);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Evidence checklist</CardTitle>
        <p className="text-xs text-muted-foreground">
          Facts from the NBI record and inspection files, with points. They back up the model&apos;s ranking; they
          do not set it.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:gap-6">
        <div className="flex shrink-0 flex-col gap-0.5">
          <span className="font-mono text-2xl font-medium tabular-nums">{bridge.score}</span>
          <span className="text-xs font-medium text-muted-foreground">Evidence points</span>
        </div>
        {reasons.length === 0 ? (
          <p className="text-sm text-muted-foreground">No checklist item applies to this bridge, so it has 0 points.</p>
        ) : (
          <ul className="flex flex-1 flex-col divide-y">
            {reasons.map((r) => (
              <li key={r.label} className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
                <span className="flex flex-col gap-0.5">
                  {r.label}
                  <CitationLink citation={citationFor(r.label, bridge, citations)} />
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">+{r.points}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
