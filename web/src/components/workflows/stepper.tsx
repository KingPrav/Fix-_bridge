import { Check, ExternalLink, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { STAGES, STAGE_LABEL, type Source, type Step, type Workflow } from "@/lib/workflows/types";
import { StatusBadge, StepTagBadge } from "./status-badge";

const KIND_LABEL: Record<Source["kind"], string> = {
  data: "Data",
  rule: "Rule",
  report: "Report",
  simulated: "Simulated",
};

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function SourceLine({ s }: { s: Source }) {
  const inner = (
    <>
      <span
        className={cn(
          "mr-1.5 inline-flex rounded-sm border px-1 text-[0.7rem] leading-4",
          s.kind === "simulated" ? "border-dashed text-muted-foreground" : "text-muted-foreground",
        )}
      >
        {KIND_LABEL[s.kind]}
      </span>
      {s.label}
      {s.assumed && <span className="ml-1 text-muted-foreground">(Assumed)</span>}
    </>
  );
  return (
    <li className="text-xs">
      {s.href ? (
        <a
          href={s.href}
          target={s.href.startsWith("/api/") ? "_blank" : undefined}
          rel={s.href.startsWith("/api/") ? "noreferrer" : undefined}
          className="underline-offset-4 hover:underline"
        >
          {inner}
          {s.href.startsWith("/api/") ? (
            <FileText className="ml-1 inline size-3" aria-label="PDF" />
          ) : (
            <ExternalLink className="ml-1 inline size-3" aria-hidden />
          )}
        </a>
      ) : (
        inner
      )}
      <div className="pl-0.5 font-mono text-[0.7rem] break-all text-muted-foreground">{s.ref}</div>
    </li>
  );
}

function StepCard({ step, titleOf }: { step: Step; titleOf: (id: string) => string }) {
  const st = step.status;
  return (
    <li id={step.id} className="relative scroll-mt-16 pb-5 pl-8 last:pb-0">
      <span
        className={cn(
          "absolute top-1 left-0 flex size-5 items-center justify-center rounded-full border bg-background",
          st.kind === "blocked" && "border-priority",
          st.kind === "done" && "bg-muted",
        )}
        aria-hidden
      >
        {st.kind === "done" ? (
          <Check className="size-3" />
        ) : (
          <span className={cn("size-2 rounded-full", st.kind === "blocked" ? "bg-priority" : st.kind === "ready" ? "bg-foreground" : "bg-muted-foreground/40")} />
        )}
      </span>
      <div className="flex flex-col gap-1.5 rounded-lg border p-3 print:break-inside-avoid">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className={cn("text-sm font-medium", st.kind === "done" && "text-muted-foreground line-through")}>{step.title}</h3>
          <StatusBadge status={st} />
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
          <dt className="text-muted-foreground">Owner</dt>
          <dd>{step.owner.label}</dd>
          <dt className="text-muted-foreground">Due</dt>
          <dd className={step.due.overdue ? "font-medium" : undefined}>
            {step.due.text}
            {step.due.assumed && <span className="text-muted-foreground"> (Assumed)</span>}
          </dd>
          {st.kind === "blocked" && (
            <>
              <dt className="text-muted-foreground">Blocked</dt>
              <dd>{st.text}</dd>
            </>
          )}
          {st.kind === "waiting" && (
            <>
              <dt className="text-muted-foreground">Waits on</dt>
              <dd>
                <a href={`#${st.on}`} className="underline underline-offset-4">
                  {titleOf(st.on)}
                </a>
              </dd>
            </>
          )}
          {st.kind === "done" && (
            <>
              <dt className="text-muted-foreground">Done</dt>
              <dd>{st.text}</dd>
            </>
          )}
        </dl>
        <p className="text-sm text-muted-foreground">{step.why}</p>
        {step.items && step.items.length > 0 && (
          <ul className="flex flex-col divide-y rounded-md border text-xs">
            {step.items.map((it, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-2 py-1.5">
                <span className={it.done ? "text-muted-foreground line-through" : undefined}>
                  {it.label}
                  {it.qty && <span className="text-muted-foreground"> · {it.qty}</span>}
                </span>
                <span className="text-right font-mono tabular-nums">
                  {it.cost == null ? <span className="text-muted-foreground">Unpriced</span> : usd(it.cost)}
                </span>
                {it.note && <span className="col-span-2 text-muted-foreground">{it.note}</span>}
              </li>
            ))}
          </ul>
        )}
        <details className="text-xs" open={false}>
          <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">
            Sources ({step.sources.length})
          </summary>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {step.sources.map((s, i) => (
              <SourceLine key={i} s={s} />
            ))}
          </ul>
        </details>
        {step.tags && step.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {step.tags.map((t) => (
              <StepTagBadge key={t} tag={t} />
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

/** Vertical checklist, grouped by stage in workflow order. Stages with no steps are left out. */
export function WorkflowStepper({ workflow }: { workflow: Workflow }) {
  const byId = new Map(workflow.steps.map((s) => [s.id, s]));
  const titleOf = (id: string) => byId.get(id)?.title ?? id;
  return (
    <ol className="flex flex-col gap-6">
      {STAGES.map((stage, n) => {
        const steps = workflow.steps.filter((s) => s.stage === stage);
        if (!steps.length) return null;
        return (
          <li key={stage} className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">
              <span className="mr-2 font-mono text-muted-foreground">{n + 1}</span>
              {STAGE_LABEL[stage]}
            </h2>
            <ol className="relative flex flex-col before:absolute before:top-2 before:bottom-2 before:left-2.5 before:w-px before:bg-border">
              {steps.map((s) => (
                <StepCard key={s.id} step={s} titleOf={titleOf} />
              ))}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}
