import Link from "next/link";
import { FileSearch, FileText, ScanText } from "lucide-react";
import { SimulatedTag } from "@/components/condition-badge";
import { cn } from "@/lib/utils";
import type { Citation, DocMethod } from "@/lib/doc-topics";

const tag = "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-xs text-muted-foreground";

/** How the text was read. OCR always carries its confidence so users know it may contain errors. */
export function MethodTag({
  method,
  conf,
  className,
}: {
  method: DocMethod;
  conf?: number | null;
  className?: string;
}) {
  if (method === "ocr") {
    return (
      <span className={cn(tag, className)} title="Read from a scanned image; may contain recognition errors">
        <ScanText className="size-3" strokeWidth={1.75} aria-hidden />
        OCR{conf != null && <> · {Math.round(conf)}% confidence</>}
      </span>
    );
  }
  return (
    <span className={cn(tag, className)}>
      <FileText className="size-3" strokeWidth={1.75} aria-hidden />
      Text layer
    </span>
  );
}

export function SourceTag({ source }: { source: "Public" | "Simulated" }) {
  return source === "Simulated" ? <SimulatedTag /> : <span className={tag}>Public</span>;
}

/** "Source: Routine inspection, 2023-07-25, p. 2" link that opens the viewer on the passage. */
export function CitationLink({ citation, className }: { citation: Citation | undefined; className?: string }) {
  if (!citation) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground", className)}>
      <Link
        href={citation.url}
        className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-2 hover:text-foreground focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        title={citation.snippet}
      >
        <FileSearch className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
        Source: {citation.label}, p. {citation.page}
      </Link>
      {citation.source === "Simulated" && <SimulatedTag className="py-0" />}
      {citation.method === "ocr" && <MethodTag method="ocr" conf={citation.conf} className="py-0" />}
    </span>
  );
}
