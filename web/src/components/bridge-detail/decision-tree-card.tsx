import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatProbability, ruleLabel } from "@/lib/priority";
import { cn } from "@/lib/utils";
import type { BridgePrediction } from "@/lib/model/types";
import type { TreeNode } from "@/lib/model/types";

const fmtNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatStepValue(value: string | number | null): string {
  if (value == null) return "missing";
  return typeof value === "number" ? fmtNumber.format(value) : value;
}

const verdict = (v: 0 | 1) => (v === 1 ? "Priority Review" : "Not priority");

export function DecisionTreeCard({
  prediction,
  leaf,
}: {
  prediction: BridgePrediction | null;
  leaf: TreeNode | null;
}) {
  if (!prediction) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">Why the model ranks this bridge here</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">The model has no prediction for this bridge.</p>
        </CardContent>
      </Card>
    );
  }
  const { probability, predicted, actual, path, forestProbability } = prediction;
  const agree = predicted === actual;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Why the model ranks this bridge here</CardTitle>
        <p className="text-xs text-muted-foreground">
          A decision tree predicts Priority Review from inventory items only (age, ADT, size, material, design,
          operating rating, scour code). It never sees Items 58–62 or the inspection frequency, so the rule on the
          real ratings is an independent check.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-4">
          <div className="flex flex-col gap-0.5 bg-card p-3">
            <dt className="text-xs font-medium text-muted-foreground">Probability of Priority Review</dt>
            <dd
              className={cn(
                "font-mono text-2xl font-medium tabular-nums",
                predicted === 1 && "text-priority",
              )}
            >
              {formatProbability(probability)}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 bg-card p-3">
            <dt className="text-xs font-medium text-muted-foreground">Model predicts</dt>
            <dd className="text-sm font-medium">{verdict(predicted)}</dd>
          </div>
          <div className="flex flex-col gap-0.5 bg-card p-3">
            <dt className="text-xs font-medium text-muted-foreground">Rule on real ratings</dt>
            <dd className="text-sm font-medium">{ruleLabel(actual)}</dd>
            <dd className="text-xs text-muted-foreground">{agree ? "Model agrees" : "Model disagrees"}</dd>
          </div>
          <div className="flex flex-col gap-0.5 bg-card p-3">
            <dt className="text-xs font-medium text-muted-foreground">Random forest (benchmark)</dt>
            <dd className="font-mono text-sm font-medium tabular-nums">
              {forestProbability == null ? "n/a" : formatProbability(forestProbability)}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Path through the tree</h3>
          {path.length === 0 ? (
            <p className="text-sm text-muted-foreground">The tree is a single leaf.</p>
          ) : (
            <ol className="flex flex-col divide-y rounded-md border">
              {path.map((s, i) => (
                <li
                  key={s.nodeId}
                  className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline gap-x-2 px-3 py-1.5 text-sm"
                >
                  <span className="text-right font-mono text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                  <span className="flex flex-wrap items-baseline gap-x-1.5">
                    <span>
                      {s.label} = <span className="font-mono tabular-nums">{formatStepValue(s.value)}</span>
                    </span>
                    <ArrowRight className="size-3.5 self-center text-muted-foreground" strokeWidth={1.75} aria-label="then" />
                    <span className="text-muted-foreground">
                      test <span className="font-mono tabular-nums text-foreground">{s.test}</span>
                    </span>
                    <ArrowRight className="size-3.5 self-center text-muted-foreground" strokeWidth={1.75} aria-label="then" />
                    <span className="font-medium">{s.passed ? "yes" : "no"}</span>
                  </span>
                </li>
              ))}
              <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline gap-x-2 bg-muted/40 px-3 py-1.5 text-sm">
                <span />
                <span>
                  Leaf <span className="font-mono tabular-nums">#{prediction.leafId}</span>:{" "}
                  <span className="font-mono tabular-nums">{formatProbability(probability)}</span>
                  {leaf && (
                    <span className="text-muted-foreground">
                      {" "}
                      (<span className="font-mono tabular-nums">{leaf.positives}</span> of{" "}
                      <span className="font-mono tabular-nums">{leaf.samples}</span> training bridges here met the
                      rule, balanced sample)
                    </span>
                  )}
                </span>
              </li>
            </ol>
          )}
          <p className="text-xs text-muted-foreground">
            <Link href="/model" className="underline underline-offset-4 hover:text-foreground">
              How the model was built and how well it scores
            </Link>
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
