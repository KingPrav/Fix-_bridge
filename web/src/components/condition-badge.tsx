import { CircleAlert, CircleCheck, CircleMinus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Condition } from "@/lib/types";

const MAP = {
  G: { label: "Good", Icon: CircleCheck, cls: "bg-condition-good text-condition-good-foreground" },
  F: { label: "Fair", Icon: CircleMinus, cls: "bg-condition-fair text-condition-fair-foreground" },
  P: { label: "Poor", Icon: CircleAlert, cls: "bg-condition-poor text-condition-poor-foreground" },
} as const;

export function conditionLabel(c: Condition) {
  return MAP[c].label;
}

/** Condition always carries its word; colour is never the only signal. */
export function ConditionBadge({ condition, className }: { condition: Condition; className?: string }) {
  const { label, Icon, cls } = MAP[condition];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium",
        cls,
        className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      {label}
    </span>
  );
}

/** Simulated data is always labelled (CLAUDE.md). */
export function SimulatedTag({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground",
        className,
      )}
    >
      Simulated
    </span>
  );
}
