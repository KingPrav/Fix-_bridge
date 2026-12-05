import { cn } from "@/lib/utils";

/** Provenance tag: Simulated, Assumed and Modelled values are always labelled (CLAUDE.md). */
export function Tag({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm border border-dashed px-1.5 py-0.5 text-xs leading-none text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}
