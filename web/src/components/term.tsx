import { GLOSSARY } from "@/lib/actions";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** An industry term with its definition on hover/focus. Falls back to plain text if undefined. */
export function Term({ k, children, className }: { k: string; children?: React.ReactNode; className?: string }) {
  const def = GLOSSARY[k];
  const label = children ?? k;
  if (!def) return <>{label}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <abbr
          tabIndex={0}
          title={def}
          className={cn("cursor-help no-underline decoration-dotted underline-offset-2 hover:underline focus-visible:underline", className)}
        >
          {label}
        </abbr>
      </TooltipTrigger>
      <TooltipContent className="max-w-64 text-xs">{def}</TooltipContent>
    </Tooltip>
  );
}
