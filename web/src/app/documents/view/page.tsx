import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DocViewer } from "@/components/documents/doc-viewer";
import { SourceTag } from "@/components/documents/tags";
import { Skeleton } from "@/components/ui/skeleton";
import { getViewerDoc } from "@/lib/doc-index";
import type { Box } from "@/lib/doc-topics";
import { reportUrl } from "@/lib/reports";

export const metadata: Metadata = { title: "Document viewer · BridgeWatch MA" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function parseBox(raw: string): Box | null {
  const parts = raw.split(",").map(Number);
  if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return null;
  return parts as Box;
}

export default function DocumentViewPage({ searchParams }: PageProps<"/documents/view">) {
  return (
    <Suspense fallback={<ViewerSkeleton />}>
      <Viewer searchParams={searchParams} />
    </Suspense>
  );
}

function ViewerSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading document">
      <Skeleton className="h-5 w-64" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-[60svh] w-full" />
    </div>
  );
}

async function Viewer({ searchParams }: Pick<PageProps<"/documents/view">, "searchParams">) {
  const sp = await searchParams;
  const file = first(sp.file);
  const doc = file ? await getViewerDoc(file) : null;
  const back = (
    <Link
      href="/documents"
      className="inline-flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
      All documents
    </Link>
  );
  if (!doc) {
    return (
      <div className="flex flex-col gap-2">
        {back}
        <h1 className="text-xl font-semibold">Document not found</h1>
        <p className="text-sm text-muted-foreground">
          This link doesn&apos;t match a document in the index. Search the documents to find it.
        </p>
      </div>
    );
  }
  const page = Number.parseInt(first(sp.page), 10);
  const box = parseBox(first(sp.box));
  const q = first(sp.q).slice(0, 100);
  const name = doc.file.split("/").pop() ?? doc.file;
  return (
    <div className="flex flex-col gap-3">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 truncate font-mono text-xl font-medium">{name}</h1>
        <SourceTag source={doc.source} />
      </div>
      <DocViewer
        key={`${doc.file}|${page}|${box?.join(",")}|${q}`}
        doc={doc}
        pdfUrl={reportUrl(doc.file)}
        initialPage={Number.isFinite(page) ? page : 1}
        box={box}
        q={q}
      />
    </div>
  );
}
