import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { SimulatedTag } from "@/components/condition-badge";
import { Term } from "@/components/term";
import { ACTION_BANDS, actionBand, urgentFlags, type ActionBand } from "@/lib/actions";
import type { BridgeSummary, Kpis } from "@/lib/types";

const ORDER: ActionBand[] = ["cyclical", "condition", "rehab"];

/** NBI and element rules per band, with the industry terms wrapped. */
const RULE: Record<ActionBand, ReactNode> = {
  cyclical: (
    <>
      Lowest of <Term k="Item 58">Items 58</Term>/<Term k="Item 59">59</Term>/<Term k="Item 60">60</Term> is
      7–9; elements mostly <Term k="CS1" />
    </>
  ),
  condition: (
    <>
      Lowest of <Term k="Item 58">Items 58</Term>/<Term k="Item 59">59</Term>/<Term k="Item 60">60</Term> is
      5–6; elements in <Term k="CS2" />–<Term k="CS3" />
    </>
  ),
  rehab: (
    <>
      Lowest of <Term k="Item 58">Items 58</Term>/<Term k="Item 59">59</Term>/<Term k="Item 60">60</Term> is 4
      or less; elements in <Term k="CS4" />
    </>
  ),
};

const n = (v: number) => v.toLocaleString("en-US");

function Stat({ label, value, caption, tag }: { label: ReactNode; value: number; caption: ReactNode; tag?: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b py-2 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {tag}
      </div>
      <span className="font-mono text-lg font-medium tabular-nums">{n(value)}</span>
      <span className="text-xs text-muted-foreground">{caption}</span>
    </div>
  );
}

export function WorkSummary({ kpis, bridges }: { kpis: Kpis; bridges: BridgeSummary[] }) {
  const total = bridges.length;
  const counts = { cyclical: 0, condition: 0, rehab: 0 } as Record<ActionBand, number>;
  const urgent = { cyclical: 0, condition: 0, rehab: 0 } as Record<ActionBand, number>;
  for (const b of bridges) {
    const band = actionBand(b);
    counts[band]++;
    if (urgentFlags(b).length) urgent[band]++;
  }
  const withOpenWos = bridges.filter((b) => b.openWorkOrders > 0).length;

  return (
    <section className="flex flex-col gap-2" aria-labelledby="work-type">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="work-type" className="text-sm font-semibold">
          What kind of work
        </h2>
        <p className="text-xs text-muted-foreground">
          Per FHWA&apos;s <cite className="not-italic">Bridge Preservation Guide</cite> (2018, FHWA-HIF-18-022),
          worst-first programs cost more over time. Keep Good and Fair bridges on preservation while Poor bridges get
          fixed.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-[1fr_1fr_1fr_0.8fr]">
        {ORDER.map((key) => {
          const band = ACTION_BANDS[key];
          const pct = total ? Math.round((counts[key] / total) * 100) : 0;
          return (
            <Card key={key} className="gap-1.5 rounded-lg px-4 py-4 shadow-none">
              <span className="text-xs font-medium text-muted-foreground">{band.label}</span>
              <span className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-medium tabular-nums">{n(counts[key])}</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">{pct}%</span>
              </span>
              <span className="text-xs">{RULE[key]}</span>
              <span className="text-xs text-muted-foreground">{band.examples}.</span>
              {urgent[key] > 0 && (
                <span className="mt-auto pt-1 text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums text-foreground">{urgent[key]}</span> of these also on
                  the act-now list
                </span>
              )}
            </Card>
          );
        })}
        <Card className="gap-0 rounded-lg px-4 py-4 shadow-none md:col-span-3 xl:col-span-1">
          <Stat
            label={<Term k="Good / Fair / Poor">Rated Poor</Term>}
            value={kpis.poor}
            caption={`${total ? Math.round((kpis.poor / total) * 100) : 0}% of ${total}`}
          />
          <Stat
            label={
              <>
                Posted or closed (<Term k="Item 41" />)
              </>
            }
            value={kpis.postedOrClosed}
            caption="Load posting, closure, shoring or temporary structure"
          />
          <Stat
            label="Open work orders"
            value={kpis.openWorkOrders}
            caption={`On ${withOpenWos} of ${total} bridges`}
            tag={<SimulatedTag />}
          />
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        Band comes from the lowest NBI component rating. Inspection due dates are not ranked: against the 2025
        NBI snapshot, <span className="font-mono tabular-nums">{kpis.inspectionOverdue}</span> of{" "}
        <span className="font-mono tabular-nums">{kpis.total}</span> would read as overdue (
        <Term k="Item 91" />
        ).
      </p>
    </section>
  );
}
