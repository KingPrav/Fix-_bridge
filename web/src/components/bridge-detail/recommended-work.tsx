import { TriangleAlert } from "lucide-react";
import { SimulatedTag } from "@/components/condition-badge";
import { CitationLink } from "@/components/documents/tags";
import { Term } from "@/components/term";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTION_BANDS, actionBand } from "@/lib/actions";
import { topicOf, type Citation, type TopicKey } from "@/lib/doc-topics";
import type { BridgeSummary, ElementRow } from "@/lib/types";
import { formatNumber, formatUsd, formatUsdShort } from "./format";
import type { NbiExtra } from "./nbi-extra";
import {
  FHWA_MA_UNIT_COST,
  GROUP_LABEL,
  GROUP_ORDER,
  REHAB_RATIO,
  cyclicalItems,
  elementTreatments,
  rehabVsReplace,
  type ElementTreatment,
  type Season,
} from "./treatments";

const th = "text-xs font-medium text-muted-foreground";
const CS_WORD = { 2: "Fair", 3: "Poor", 4: "Severe" } as const;

type Citations = Partial<Record<TopicKey, Citation>>;

/** Report topic behind each safety and cyclical line (keys from safetyActions() and cyclicalItems()). */
const SAFETY_TOPIC: Record<string, TopicKey> = {
  closed: "closed",
  posted: "posting",
  pending: "posting",
  shoring: "shoring",
  temp: "shoring",
  scour: "scour",
  item67: "item67",
};
const CYCLICAL_TOPIC: Record<string, TopicKey> = {
  flush: "drainage",
  seal: "deck",
  bearings: "bearing",
  "seal-sub": "substructure",
};

// ------------------------------------------------------------------ safety

interface SafetyAction {
  key: string;
  work: string;
  finding: string;
  source: string;
}

/** Items that override the band. Mirrors urgentFlags() in lib/actions.ts, with the work that follows. */
function safetyActions(b: BridgeSummary): SafetyAction[] {
  const out: SafetyAction[] = [];
  const code = b.postingStatus;
  if (code === "K") {
    out.push({
      key: "closed",
      work: "Keep the bridge closed and the detour signed. Programme replacement or major rehabilitation.",
      finding: "Item 41 code K: closed to traffic",
      source: "FHWA Coding Guide Item 41; 07-rehab-replace rule R1",
    });
  } else if (code === "P" || code === "R") {
    out.push({
      key: "posted",
      work: "Keep the load-limit signs up and check them each visit. Strengthen or replace, chosen by life-cycle cost.",
      finding: `Item 41 code ${code}: ${b.postingLabel.toLowerCase()}`,
      source: "23 CFR 650.313 (post within 30 days of the rating); 07-rehab-replace rule R4",
    });
  } else if (code === "D") {
    out.push({
      key: "shoring",
      work: "Inspect the temporary shoring on every visit. The bridge is open only because of it.",
      finding: "Item 41 code D: open with temporary shoring",
      source: "FHWA Coding Guide Item 41",
    });
  } else if (code === "B") {
    out.push({
      key: "pending",
      work: "Put up the load posting the rating calls for.",
      finding: "Item 41 code B: posting recommended but not yet in place",
      source: "23 CFR 650.313 (post within 30 days of the rating)",
    });
  } else if (code === "E") {
    out.push({
      key: "temp",
      work: "Inspect the temporary structure on every visit until the permanent bridge is back.",
      finding: "Item 41 code E: temporary structure in place",
      source: "FHWA Coding Guide Item 41",
    });
  }
  if (b.scourCritical) {
    const immediate = b.scourCode === "2" || b.scourCode === "1" || b.scourCode === "0";
    out.push({
      key: "scour",
      work: immediate
        ? "Install scour countermeasures now. Until then, follow the Plan of Action: watch flood stages and close at the set trigger."
        : "Keep the scour Plan of Action current (flood watch, closure trigger, inspection after floods) and program a countermeasure.",
      finding: `Item 113 code ${b.scourCode}: scour critical`,
      source: "FHWA Coding Guide Item 113; HEC-18 (2012); HEC-23 (2009)",
    });
  }
  if (b.structuralEval != null && b.structuralEval <= 2) {
    out.push({
      key: "item67",
      work: "Review the load rating now, restrict or close as it requires, and program replacement.",
      finding: `Item 67 = ${b.structuralEval}: basically intolerable, high priority for replacement`,
      source: "FHWA Coding Guide Item 67",
    });
  }
  return out;
}

// ------------------------------------------------------------------ cells

function SeasonText({ season }: { season: Season }) {
  return (
    <span>
      {season.text}
      {season.simulated && <span className="text-muted-foreground"> (Simulated)</span>}
    </span>
  );
}

function CostCell({ t }: { t: ElementTreatment }) {
  if (!t.price) return <span className="text-xs text-muted-foreground">{t.unpricedReason}</span>;
  const { cost, pay, basis } = t.price;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-mono tabular-nums">{formatUsd(cost)}</span>
      <span className="text-xs text-muted-foreground">
        Item <span className="font-mono">{pay.item}</span> at {formatUsd(pay.price)}/{pay.unit}, contract{" "}
        <span className="font-mono">{pay.contracts}</span>
        {basis && `. ${basis}`}
      </span>
    </div>
  );
}

function CsCell({ cs }: { cs: 2 | 3 | 4 }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="size-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: `var(--cs-${cs})` }} aria-hidden />
      <Term k={`CS${cs}`} />
      <span className="text-muted-foreground">{CS_WORD[cs]}</span>
    </span>
  );
}

// ------------------------------------------------------------------ panel

export function RecommendedWork({
  bridge,
  elements,
  extra,
  citations = {},
}: {
  bridge: BridgeSummary;
  elements: ElementRow[];
  extra: NbiExtra;
  citations?: Citations;
}) {
  const cite = (topic: TopicKey | null | undefined) => (topic ? citations[topic] : undefined);
  const band = actionBand(bridge);
  const def = ACTION_BANDS[band];
  const safety = safetyActions(bridge);
  const rows = elementTreatments(elements);
  const priced = rows.filter((r) => r.price);
  const pricedTotal = priced.reduce((s, r) => s + (r.price?.cost ?? 0), 0);
  const hasElements = elements.length > 0;
  const closed = bridge.postingStatus === "K";
  const allCyclical = cyclicalItems({
    deck: bridge.deck,
    substructure: bridge.substructure,
    adt: bridge.adt,
    overWater: bridge.scourCode != null && bridge.scourCode !== "N",
    hasBearings: hasElements ? elements.some((e) => e.elementNo >= 310 && e.elementNo <= 316) : null,
    concreteDeck: hasElements ? elements.some((e) => [12, 13, 15, 16, 38].includes(e.elementNo)) : null,
    wearingSurface: elements.some((e) => e.elementNo === 510),
  });
  // A closed bridge gets the flush only; sealing pays off only on a structure that stays in service.
  const cyclical = closed ? allCyclical.filter((c) => c.key === "flush") : allCyclical;
  const rr = band === "rehab" ? rehabVsReplace(bridge.deckArea, extra.nhs) : null;

  const ratings = [
    ["deck", bridge.deck],
    ["superstructure", bridge.superstructure],
    ["substructure", bridge.substructure],
    ["culvert", bridge.culvert],
  ].filter(([, v]) => v != null);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Recommended work</CardTitle>
        <p className="text-xs text-muted-foreground">
          Worked out from this bridge&apos;s NBI ratings and element condition states with fixed rules. Each line names
          its source. Costs are indicative and cover only the MassDOT pay items that match the element&apos;s unit.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {/* Safety */}
        {safety.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Act first: safety</h3>
            <ul className="flex flex-col divide-y rounded-md border">
              {safety.map((s) => (
                <li key={s.key} className="flex gap-3 border-l-2 border-l-priority px-3 py-2">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-priority" strokeWidth={1.75} aria-hidden />
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm">{s.work}</span>
                    <span className="text-xs text-muted-foreground">
                      Finding: {s.finding}. Source: {s.source}.
                    </span>
                    <CitationLink citation={cite(SAFETY_TOPIC[s.key])} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* FHWA action band */}
        <section className="grid gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-0.5 bg-card p-3">
            <span className="text-xs font-medium text-muted-foreground">FHWA action band</span>
            <span className="text-base font-semibold">{def.label}</span>
            <span className="text-xs text-muted-foreground">{def.source}</span>
          </div>
          <div className="flex flex-col gap-1 bg-card p-3 text-sm">
            <p>
              Lowest NBI rating is <span className="font-mono tabular-nums">{bridge.lowestRating ?? "N/A"}</span>
              {ratings.length > 0 && (
                <span className="text-muted-foreground">
                  {" "}
                  ({ratings.map(([k, v]) => `${k} ${v}`).join(", ")})
                </span>
              )}
              . Rule: {def.nbi}; {def.cs.charAt(0).toLowerCase() + def.cs.slice(1)} → {def.label}.
            </p>
            <p className="text-muted-foreground">Typical work: {def.examples}.</p>
          </div>
        </section>

        {/* Element-level work */}
        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Element repairs</h3>
            {hasElements && rows.length > 0 && (
              <p className="text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">{priced.length}</span> of{" "}
                <span className="font-mono tabular-nums">{rows.length}</span> lines priced
                {priced.length > 0 && (
                  <>
                    , <span className="font-mono tabular-nums text-foreground">{formatUsd(pricedTotal)}</span> for
                    the priced lines only (a floor, not an estimate)
                  </>
                )}
              </p>
            )}
          </div>
          {!hasElements ? (
            <p className="text-sm text-muted-foreground">
              No element inspection data for this bridge. FHWA element data covers National Highway System bridges
              only, so element-level work can&apos;t be listed here. Use the band guidance above and the latest
              inspection report.
            </p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Every element is in CS1 Good. No condition-based repairs; keep up the cyclical work below.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={th}>Element</TableHead>
                  <TableHead className={th}>Condition state</TableHead>
                  <TableHead className={`${th} text-right`}>Quantity</TableHead>
                  <TableHead className={th}>Work</TableHead>
                  <TableHead className={th}>Indicative cost</TableHead>
                  <TableHead className={th}>
                    <span className="inline-flex items-center gap-1.5">
                      Who <SimulatedTag />
                    </span>
                  </TableHead>
                  <TableHead className={th}>Season limit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {GROUP_ORDER.map((g) => {
                  const groupRows = rows.filter((r) => r.group === g);
                  if (groupRows.length === 0) return null;
                  return [
                    <TableRow key={g} className="bg-muted/40 hover:bg-muted/40">
                      <TableCell colSpan={7} className="py-1.5 text-xs font-medium text-muted-foreground">
                        {GROUP_LABEL[g]}
                      </TableCell>
                    </TableRow>,
                    ...groupRows.map((t) => (
                      <TableRow key={t.key} className="align-top">
                        <TableCell className="max-w-48 whitespace-normal">
                          <span className="font-mono tabular-nums text-muted-foreground">{t.elementNo}</span>{" "}
                          {t.elementName}
                          {t.parentElementNo != null && (
                            <span className="block text-xs text-muted-foreground">
                              on element <span className="font-mono">{t.parentElementNo}</span>
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <CsCell cs={t.cs} />
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <span className="font-mono tabular-nums">
                            {formatNumber(t.qty)} {t.unit}
                          </span>
                          <span className="block font-mono text-xs tabular-nums text-muted-foreground">
                            {t.share < 0.01 ? "<1" : Math.round(t.share * 100)}% of element
                          </span>
                        </TableCell>
                        <TableCell className="min-w-48 whitespace-normal">
                          {t.treatment}
                          {t.note && <span className="block text-xs text-muted-foreground">{t.note}</span>}
                          <CitationLink
                            citation={cite(topicOf(t.elementName) ?? topicOf(t.treatment))}
                            className="mt-0.5"
                          />
                        </TableCell>
                        <TableCell className="min-w-48 whitespace-normal">
                          <CostCell t={t} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{t.crew}</TableCell>
                        <TableCell className="min-w-40 whitespace-normal text-xs">
                          <SeasonText season={t.season} />
                        </TableCell>
                      </TableRow>
                    )),
                  ];
                })}
              </TableBody>
            </Table>
          )}
        </section>

        {/* Cyclical preservation */}
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Cyclical preservation</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={th}>Work</TableHead>
                <TableHead className={th}>Interval</TableHead>
                <TableHead className={th}>Why</TableHead>
                <TableHead className={th}>
                  <span className="inline-flex items-center gap-1.5">
                    Who <SimulatedTag />
                  </span>
                </TableHead>
                <TableHead className={th}>Season</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...cyclical]
                .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))
                .map((c) => (
                  <TableRow key={c.key} className="align-top">
                    <TableCell className="min-w-48 whitespace-normal">{c.work}</TableCell>
                    <TableCell className="whitespace-nowrap">{c.interval}</TableCell>
                    <TableCell className="min-w-56 whitespace-normal text-xs">
                      {c.why}
                      <span className="block text-muted-foreground">Source: {c.source}</span>
                      <CitationLink citation={cite(CYCLICAL_TOPIC[c.key])} className="mt-0.5" />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{c.crew}</TableCell>
                    <TableCell className="min-w-36 whitespace-normal text-xs">
                      <SeasonText season={c.season} />
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
          {closed && (
            <p className="text-xs text-muted-foreground">
              The bridge is closed, so only the flush is listed. Sealing pays off only on a structure that stays in
              service.
            </p>
          )}
          {band === "rehab" && (
            <p className="text-xs text-muted-foreground">
              If replacement is programmed within about 10 years, keep the spring flush and limit repairs to the
              minimum (NCHRP 20-07/234).
            </p>
          )}
        </section>

        {/* Rehab vs replace */}
        {band === "rehab" && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Rehabilitate or replace: indicative cost</h3>
            {rr ? (
              <>
                <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-3">
                  <div className="flex flex-col gap-0.5 bg-card p-3">
                    <dt className="text-xs font-medium text-muted-foreground">Deck area</dt>
                    <dd className="font-mono text-sm tabular-nums">
                      {formatNumber(Math.round(rr.ft2))} ft²
                      <span className="text-muted-foreground">
                        {" "}
                        × {formatUsd(rr.unit)}/ft² ({extra.nhs ? "NHS" : "non-NHS"})
                      </span>
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 bg-card p-3">
                    <dt className="text-xs font-medium text-muted-foreground">Replace</dt>
                    <dd className="font-mono text-2xl font-medium tabular-nums">{formatUsdShort(rr.replace)}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5 bg-card p-3">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Rehabilitate ({Math.round(REHAB_RATIO * 100)}% of replace)
                    </dt>
                    <dd className="font-mono text-2xl font-medium tabular-nums">{formatUsdShort(rr.rehab)}</dd>
                  </div>
                </dl>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-xs text-muted-foreground">
                  {bridge.deck != null &&
                    bridge.deck <= 4 &&
                    (bridge.superstructure ?? 0) >= 5 &&
                    (bridge.substructure ?? 0) >= 5 && (
                      <li>
                        Only the deck is Poor. Compare deck replacement or a structural overlay before whole-bridge
                        work (07-rehab-replace rule R6).
                      </li>
                    )}
                  {bridge.superstructure != null &&
                    bridge.superstructure <= 4 &&
                    (bridge.substructure ?? 0) >= 5 && (
                      <li>
                        Substructure is rated 5 or better, so replacing the superstructure on the existing
                        substructure is an option.
                      </li>
                    )}
                  <li>
                    Choose by life-cycle cost. 68% is FHWA&apos;s estimating ratio for rehabilitation, not a decision
                    threshold.
                  </li>
                  <li>At rehab, consider eliminating deck joints (link slab or integral abutment).</li>
                  <li>
                    Indicative only: deck area × FHWA Bridge Replacement Unit Costs 2025 for Massachusetts (
                    {formatUsd(FHWA_MA_UNIT_COST.nhs)}/ft² NHS, {formatUsd(FHWA_MA_UNIT_COST.nonNhs)}/ft² non-NHS).
                    Excludes mobilization, demolition, right-of-way, utilities and contingency.
                  </li>
                </ul>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No deck area on file, so no indicative cost.</p>
            )}
          </section>
        )}

        <p className="border-t pt-3 text-xs text-muted-foreground">
          Sources: treatments from FHWA Bridge Preservation Guide (2018) Appendix B and the NJDOT Pontis Coding Guide
          (2003); element units from FHWA SNBIBE (2014). Prices are median low bids from MassDOT 2026 contracts
          612159 (Bernardston), 608634 (Deerfield) and 612184 (Revere). Crews and in-house winter limits come from a
          simulated crew calendar. Paint and paving limits: KTC-16-22 and MassDOT Controls Guidelines (2024). A
          licensed engineer signs off before any of this goes to a work order.
        </p>
      </CardContent>
    </Card>
  );
}
