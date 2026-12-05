import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { SimulatedTag } from "@/components/condition-badge";
import { ImportanceChart } from "@/components/model/importance-chart";
import { ConfusionMatrix, MetricsTable, PlainAccuracy, type MetricsColumn } from "@/components/model/metrics";
import { TreeView } from "@/components/model/tree-view";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FhwaBands, type BandCount } from "@/components/model/fhwa-bands";
import { Term } from "@/components/term";
import { actionBand, type ActionBand } from "@/lib/actions";
import { getBridges, getModelArtifact } from "@/lib/data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Model and method · BridgeWatch MA" };

const fmt = new Intl.NumberFormat("en-US");
const head = "h-9 px-3 text-xs font-medium text-muted-foreground";
const isSimulated = (s: string) => /simulated/i.test(s);

function Section({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        {intro && <p className="max-w-3xl text-sm text-muted-foreground">{intro}</p>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

function Stat({ label, value, caption }: { label: string; value: string; caption?: string }) {
  return (
    <div className="flex flex-col gap-0.5 bg-card p-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xl font-medium tabular-nums">{value}</dd>
      {caption && <dd className="text-xs text-muted-foreground">{caption}</dd>}
    </div>
  );
}

function Params({ params }: { params: Record<string, string | number> }) {
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {Object.entries(params).map(([k, v]) => (
        <div key={k} className="flex gap-1">
          <dt>{k}</dt>
          <dd className="font-mono text-foreground tabular-nums">{String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function ModelPage() {
  const [m, bridges] = await Promise.all([getModelArtifact(), getBridges()]);
  const { label, split, tree, forest, focusMetrics } = m;
  const trained = m.trainedAt.slice(0, 10);

  const testColumns: MetricsColumn[] = [{ label: "Decision tree, test set", metrics: tree.metrics }];
  if (forest) testColumns.push({ label: "Random forest, test set", metrics: forest.metrics });
  testColumns.push({ label: `Decision tree, ${split.focusBridges} focus bridges`, metrics: focusMetrics.tree });
  if (focusMetrics.forest)
    testColumns.push({ label: `Random forest, ${split.focusBridges} focus bridges`, metrics: focusMetrics.forest });

  const importance = tree.importance.filter((r) => r.importance > 0).sort((a, b) => b.importance - a.importance);
  const forestImportance = new Map((forest?.importance ?? []).map((r) => [r.feature, r.importance]));
  const unusedFeatures = tree.importance.filter((r) => r.importance === 0).map((r) => r.label);

  // The inspection-interval finding, worded from the artifact's own audit entry.
  const interval = m.excluded.find((e) => /INSPECT_FREQ/i.test(e.name));
  const otherExcluded = m.excluded.filter((e) => e !== interval);

  const bandCounts: Record<ActionBand, BandCount> = {
    cyclical: { total: 0, flagged: 0 },
    condition: { total: 0, flagged: 0 },
    rehab: { total: 0, flagged: 0 },
  };
  for (const b of bridges) {
    const c = bandCounts[actionBand(b)];
    c.total += 1;
    if (b.model?.predicted === 1) c.flagged += 1;
  }

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">Model and method</h1>
        <div className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-sm [&>p]:max-w-3xl">
          <h2 className="text-sm font-semibold">In short</h2>
          <p>
            A decision tree estimates how likely each bridge is to meet the {label.name} rule, using only inventory
            facts such as age, traffic, span length and operating rating.
          </p>
          <p>
            It is not a condition rating and not a deterioration forecast: it never sees Items 58 to 62, and it
            cannot say how fast a bridge is getting worse.
          </p>
          <p>
            Use it to order the{" "}
            <Link href="/bridges" className="underline underline-offset-4 hover:text-foreground">
              bridge list
            </Link>{" "}
            so the likeliest cases are looked at first; the engineer reads the inspection record and decides the
            work.
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Version <span className="font-mono">{m.version}</span> · trained{" "}
          <span className="font-mono tabular-nums">{trained}</span> · {m.source}
        </p>
      </div>

      <Section
        title="How the label works"
        intro={`${label.name} is a yes/no label. A bridge gets it when any one of these holds on its NBI 2025 record:`}
      >
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
          {label.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
        <dl className="grid max-w-3xl grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          <dt className="font-mono text-xs leading-5 whitespace-nowrap">
            <Term k="Item 58">58</Term>, <Term k="Item 59">59</Term>, <Term k="Item 60">60</Term>, 62
          </dt>
          <dd>
            Deck, superstructure, substructure and culvert ratings. The lowest sets{" "}
            <Term k="Good / Fair / Poor">Good / Fair / Poor</Term>.
          </dd>
          <dt className="font-mono text-xs leading-5">
            <Term k="ADT">29</Term>
          </dt>
          <dd>
            Average daily traffic. &ldquo;Busy&rdquo; means at least{" "}
            <span className="font-mono tabular-nums">{fmt.format(Math.ceil(label.adtThreshold))}</span> vehicles a
            day, the top quarter of the training bridges.
          </dd>
          <dt className="font-mono text-xs leading-5">
            <Term k="Item 67">67</Term>
          </dt>
          <dd>Structural evaluation appraisal.</dd>
        </dl>
        <p className="max-w-3xl text-sm">
          The rule is a screening line drawn by BridgeWatch, not an FHWA or MassDOT definition. The tree learns which
          inventory traits go with it. A high priority % on a bridge that does not meet the rule today is a reason to
          look, not a finding, so the bridge list shows &ldquo;Rule met&rdquo; next to every percentage.
        </p>
      </Section>

      <Section
        title="What was left out and why"
        intro="The label is built from condition ratings. A model allowed to see those ratings rebuilds the rule and looks perfect without telling you anything new. Everything that encodes condition, directly or through a decision made because of it, is kept out."
      >
        {interval && (
          <div className="max-w-3xl rounded-md border p-3 text-sm">
            <h3 className="font-semibold">
              <Term k="Item 91">Item 91</Term>, inspection frequency, was dropped
            </h3>
            <p className="mt-1">{interval.reason}</p>
            <p className="mt-1 text-muted-foreground">
              The inspection interval is set because of condition, so it would let the tree read the answer off the
              schedule.
            </p>
          </div>
        )}
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={head}>Excluded field</TableHead>
              <TableHead className={head}>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {otherExcluded.map((e) => (
              <TableRow key={e.name}>
                <TableCell className="px-3 py-2 align-top font-mono text-xs whitespace-normal">{e.name}</TableCell>
                <TableCell className="px-3 py-2 whitespace-normal">
                  {e.reason} {isSimulated(e.name + e.reason) && <SimulatedTag className="ml-1" />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            What the tree does see: {m.features.length} inventory fields
          </summary>
          <Table className="mt-2">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={head}>Feature</TableHead>
                <TableHead className={head}>NBI source</TableHead>
                <TableHead className={head}>What it means</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {m.features.map((f) => (
                <TableRow key={f.name}>
                  <TableCell className="px-3 py-2 align-top">{f.label}</TableCell>
                  <TableCell className="px-3 py-2 align-top font-mono text-xs whitespace-normal">
                    {f.source} {isSimulated(f.source) && <SimulatedTag className="ml-1" />}
                  </TableCell>
                  <TableCell className="px-3 py-2 whitespace-normal text-muted-foreground">{f.description}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </details>
      </Section>

      <Section
        title="How accurate it is"
        intro={`Checked against the rule on real ratings, on bridges the tree never trained on. The ${split.focusBridges} focus bridges were not balanced, so they are the realistic check. The test set was balanced half and half, which makes the tree look more precise than it will be in practice.`}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <PlainAccuracy
            title={`${split.focusBridges} focus bridges`}
            note="Never used in training. The numbers to quote."
            metrics={focusMetrics.tree}
          />
          <PlainAccuracy
            title={`Held-out test set, ${fmt.format(split.test)} bridges`}
            note="Balanced sample, so precision reads high."
            metrics={tree.metrics}
          />
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">
          A missed bridge costs more than an extra look, so recall (the second line) matters most. Missed bridges
          still show their Good / Fair / Poor class and ratings in the list.
        </p>
        <MetricsTable columns={testColumns} />
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            Counts behind the percentages, and how the data was split
          </summary>
          <div className="mt-3 flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <ConfusionMatrix title={`Decision tree, ${split.focusBridges} focus bridges`} metrics={focusMetrics.tree} />
              <ConfusionMatrix title="Decision tree, test set" metrics={tree.metrics} />
              {focusMetrics.forest && (
                <ConfusionMatrix
                  title={`Random forest, ${split.focusBridges} focus bridges (benchmark)`}
                  metrics={focusMetrics.forest}
                />
              )}
              {forest && <ConfusionMatrix title="Random forest, test set (benchmark)" metrics={forest.metrics} />}
            </div>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-5">
              <Stat label="Training pool" value={fmt.format(split.trainingPool)} caption="MA bridges, focus set removed" />
              <Stat label="Train" value={fmt.format(split.train)} caption="Balanced sample" />
              <Stat label="Test (held out)" value={fmt.format(split.test)} caption="Balanced sample" />
              <Stat label="Focus bridges" value={fmt.format(split.focusBridges)} caption="Scored, never trained on" />
              <Stat
                label="Label rate"
                value={`${(split.positiveRate * 100).toFixed(1)}%`}
                caption="Meet the rule, training pool"
              />
            </dl>
            <ol className="flex max-w-3xl list-decimal flex-col gap-1 pl-5 text-sm">
              <li>Load the Massachusetts NBI 2025 records and drop the {split.focusBridges} focus bridges.</li>
              <li>Apply the {label.name} rule to each bridge&apos;s real ratings to get the label.</li>
              <li>Build the inventory features; no condition rating or structural evaluation is among them.</li>
              <li>
                Draw a balanced sample (as many bridges that meet the rule as bridges that do not) and split it into
                train and test (seed <span className="font-mono">{split.seed}</span>). Fit the tree, and a random
                forest as a benchmark, on train; measure both on test.
              </li>
              <li>Score the {split.focusBridges} focus bridges and store each prediction with its path through the tree.</li>
            </ol>
          </div>
        </details>
      </Section>

      <Section
        title="The rules the tree learned"
        intro="Every leaf as an if/then rule, then the same tree as nested questions. Percentages are the probability of Priority Review at that point on the balanced sample; counts are training bridges."
      >
        <ol className="flex flex-col divide-y rounded-md border">
          {tree.rules.map((r, i) => (
            <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 px-3 py-1.5 text-sm">
              <span className="text-right font-mono text-xs tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="font-mono text-xs leading-5 break-words">{r}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Node tree (click a question to fold it)</h3>
          <TreeView nodes={tree.nodes} />
        </div>
        <Params params={tree.params} />
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">What the tree leans on</h3>
          <p className="max-w-3xl text-xs text-muted-foreground">
            Each field&apos;s share of the tree&apos;s splitting power. It shows what the tree uses, not what causes
            deterioration.
          </p>
          {importance.length ? (
            <ImportanceChart rows={importance.map((r) => ({ label: r.label, importance: r.importance }))} />
          ) : (
            <p className="text-sm text-muted-foreground">The tree uses no feature splits.</p>
          )}
          {unusedFeatures.length > 0 && (
            <p className="text-xs text-muted-foreground">Not used by the tree: {unusedFeatures.join(", ")}.</p>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
              Show as a table{forest ? ", with the random forest" : ""}
            </summary>
            <Table className="mt-2 tabular-nums">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={head}>Feature</TableHead>
                  <TableHead className={cn(head, "text-right")}>Decision tree</TableHead>
                  {forest && <TableHead className={cn(head, "text-right")}>Random forest</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...tree.importance]
                  .sort((a, b) => b.importance - a.importance)
                  .map((r) => (
                    <TableRow key={r.feature}>
                      <TableCell className="px-3 py-2">{r.label}</TableCell>
                      <TableCell className="px-3 py-2 text-right font-mono">{(r.importance * 100).toFixed(1)}%</TableCell>
                      {forest && (
                        <TableCell className="px-3 py-2 text-right font-mono">
                          {forestImportance.has(r.feature)
                            ? `${((forestImportance.get(r.feature) ?? 0) * 100).toFixed(1)}%`
                            : "—"}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </details>
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">Reading one bridge&apos;s path</h3>
          <ol className="flex max-w-3xl list-decimal flex-col gap-1 pl-5 text-sm">
            <li>Open a bridge. The decision tree card shows each question the tree asked about it.</li>
            <li>
              Each step reads <span className="font-mono text-xs">field = the bridge&apos;s value → test → yes or no</span>.
              Yes goes left, no goes right.
            </li>
            <li>
              The last line is the leaf. Its percentage is the bridge&apos;s priority %, and the counts say how many
              training bridges landed there and how many met the rule.
            </li>
            <li>
              Compare it with &ldquo;Rule met&rdquo;. A high percentage where the rule is not met marks a bridge that
              looks like those that needed review; check its latest inspection.
            </li>
          </ol>
        </div>
        {forest && (
          <div className="flex flex-col gap-1">
            <h3 className="text-xs font-medium text-muted-foreground">Random forest settings (benchmark only)</h3>
            <Params params={forest.params} />
          </div>
        )}
      </Section>

      <Section title="Limitations">
        <ul className="flex max-w-3xl list-disc flex-col gap-1 pl-5 text-sm">
          {m.limitations.map((l) => (
            <li key={l}>
              {l} {isSimulated(l) && <SimulatedTag className="ml-1" />}
            </li>
          ))}
        </ul>
      </Section>

      <Section
        title="How this fits FHWA practice"
        intro="The FHWA Bridge Preservation Guide (2018) sorts work by the lowest NBI rating: cyclical preservation, condition-based maintenance, or rehabilitation and replacement. The two answer different questions. The tree says which bridges to look at first; the band says what kind of work a bridge is likely to need."
      >
        <FhwaBands counts={bandCounts} />
        <p className="max-w-3xl text-sm text-muted-foreground">
          FHWA warns against fixing only the worst bridges first. A Fair bridge low in the tree&apos;s order can
          still be the cheapest place to spend: sealing or joint work in the maintain band can keep it out of Poor.
          Closures, load postings (Item 41) and scour critical codes (Item 113) call for action whatever the order.
        </p>
      </Section>
    </div>
  );
}
