import { CircleAlert, CircleCheck, CircleMinus } from "lucide-react";
import type { DataTag, ThresholdResult } from "@/lib/traffic/types";
import { cn } from "@/lib/utils";

/** Source tag: what kind of number this is. Simulated is dashed, like elsewhere in the app. */
export function SourceTag({ tag, className }: { tag: DataTag | string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 text-xs leading-none text-muted-foreground",
        tag === "Simulated" && "border-dashed",
        className,
      )}
    >
      {tag}
    </span>
  );
}

const VERDICT = {
  holds: { label: "Holds", Icon: CircleCheck, cls: "border bg-card text-foreground", note: "Peak v/c 0.85 or less" },
  strained: { label: "Strained", Icon: CircleMinus, cls: "border border-foreground/40 bg-muted text-foreground", note: "Peak v/c 0.85 to 1.0" },
  fails: { label: "Fails", Icon: CircleAlert, cls: "bg-priority text-priority-foreground", note: "Peak v/c over 1.0" },
} as const;

export function verdictText(v: ThresholdResult["verdict"]) {
  return VERDICT[v];
}

/** Verdict badge. Only "Fails" carries the attention accent; every state has its word and icon. */
export function VerdictBadge({ verdict, className }: { verdict: ThresholdResult["verdict"]; className?: string }) {
  const { label, Icon, cls } = VERDICT[verdict];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-sm px-2 py-1 text-sm font-medium", cls, className)}>
      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      {label}
    </span>
  );
}
