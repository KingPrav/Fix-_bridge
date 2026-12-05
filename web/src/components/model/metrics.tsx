import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Metrics } from "@/lib/model/types";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const head = "h-9 px-3 text-xs font-medium text-muted-foreground";

const ROWS: { key: keyof Omit<Metrics, "confusion">; label: string; help: string }[] = [
  { key: "accuracy", label: "Accuracy", help: "Bridges put on the right side of the rule" },
  { key: "precision", label: "Precision", help: "Of the bridges it flags, the share that meet the rule" },
  { key: "recall", label: "Recall", help: "Of the bridges that meet the rule, the share it flags" },
  { key: "f1", label: "F1", help: "One number that balances precision and recall" },
];

export interface MetricsColumn {
  label: string;
  metrics: Metrics;
}

export function MetricsTable({ columns }: { columns: MetricsColumn[] }) {
  return (
    <Table className="tabular-nums">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={head}>Metric</TableHead>
          {columns.map((c) => (
            <TableHead key={c.label} className={cn(head, "text-right whitespace-normal")}>
              {c.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {ROWS.map((r) => (
          <TableRow key={r.key}>
            <TableCell className="px-3 py-2">
              <div>{r.label}</div>
              <div className="text-xs text-muted-foreground">{r.help}</div>
            </TableCell>
            {columns.map((c) => (
              <TableCell key={c.label} className="px-3 py-2 text-right font-mono">
                {pct(c.metrics[r.key])}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** 2 x 2 grid: rows are what the rule says, columns what the model says. */
export function ConfusionMatrix({ title, metrics }: { title: string; metrics: Metrics }) {
  const { tp, fp, tn, fn } = metrics.confusion;
  const cell = (n: number, caption: string, correct: boolean) => (
    <div className={cn("flex flex-col gap-0.5 bg-card p-2", !correct && "bg-muted/60")}>
      <span className="font-mono text-lg font-medium tabular-nums">{n}</span>
      <span className="text-xs text-muted-foreground">{caption}</span>
    </div>
  );
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="text-xs font-medium">{title}</figcaption>
      <div className="grid grid-cols-[auto_1fr_1fr] gap-px overflow-hidden rounded-md border bg-border text-xs">
        <div className="bg-card p-2" />
        <div className="bg-card p-2 font-medium text-muted-foreground">Model: priority</div>
        <div className="bg-card p-2 font-medium text-muted-foreground">Model: not priority</div>
        <div className="bg-card p-2 font-medium text-muted-foreground">Rule: met</div>
        {cell(tp, "caught", true)}
        {cell(fn, "missed", false)}
        <div className="bg-card p-2 font-medium text-muted-foreground">Rule: not met</div>
        {cell(fp, "false alarm", false)}
        {cell(tn, "correctly passed", true)}
      </div>
    </figure>
  );
}

/** Precision and recall as sentences an engineer can repeat. */
export function PlainAccuracy({ title, note, metrics }: { title: string; note: string; metrics: Metrics }) {
  const { tp, fn } = metrics.confusion;
  const n = (v: number) => <span className="font-mono font-medium tabular-nums">{Math.round(v * 100)}</span>;
  return (
    <div className="flex flex-col gap-2 rounded-md border p-3">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted-foreground">{note}</p>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        <li>Of 100 bridges the tree flags, about {n(metrics.precision)} meet the rule.</li>
        <li>Of 100 bridges that meet the rule, the tree catches about {n(metrics.recall)}.</li>
        <li className="text-muted-foreground">
          Missed here: <span className="font-mono tabular-nums">{fn}</span> of{" "}
          <span className="font-mono tabular-nums">{tp + fn}</span> bridges that meet the rule.
        </li>
      </ul>
    </div>
  );
}
