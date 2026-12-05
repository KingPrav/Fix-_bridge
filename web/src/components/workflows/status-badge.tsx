import { Check, CircleDot, Hourglass, OctagonAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { BLOCK_LABEL, type StepStatus, type StepTag } from "@/lib/workflows/types";

/** Blocked is the one accent (safety orange); every other status stays neutral and always carries its word. */
export function StatusBadge({ status, className }: { status: StepStatus; className?: string }) {
  switch (status.kind) {
    case "blocked":
      return (
        <Badge className={cn("rounded-sm bg-priority text-priority-foreground", className)}>
          <OctagonAlert aria-hidden />
          Blocked: {BLOCK_LABEL[status.code]}
        </Badge>
      );
    case "ready":
      return (
        <Badge variant="outline" className={cn("rounded-sm", className)}>
          <CircleDot aria-hidden />
          Ready
        </Badge>
      );
    case "waiting":
      return (
        <Badge variant="outline" className={cn("rounded-sm text-muted-foreground", className)}>
          <Hourglass aria-hidden />
          Waiting
        </Badge>
      );
    case "done":
      return (
        <Badge variant="secondary" className={cn("rounded-sm", className)}>
          <Check aria-hidden />
          Done
        </Badge>
      );
  }
}

/** Provenance and timing tags. Simulated and Assumed are dashed; Overdue uses the accent outline. */
export function StepTagBadge({ tag }: { tag: StepTag }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs",
        tag === "Overdue" ? "border-priority font-medium text-foreground" : "border-dashed text-muted-foreground",
      )}
    >
      {tag}
    </span>
  );
}
