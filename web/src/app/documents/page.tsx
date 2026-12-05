import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { MethodTag, SourceTag } from "@/components/documents/tags";
import { Highlighted } from "@/components/documents/highlighted";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { getDocFacets, getDocSearch, type DocEntry, type SearchFilter } from "@/lib/doc-index";
import { citationUrl } from "@/lib/doc-topics";

export const metadata: Metadata = { title: "Documents · BridgeWatch MA" };

const fmt = new Intl.NumberFormat("en-US");
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const baseName = (file: string) => file.split("/").pop() ?? file;
const folderLabel = (f: string) =>
  f
    .replace(/^(PUBLIC|SIMULATED)_/, "")
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());

export default function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">Documents</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Search the text of every inspection report, bid tabulation and town assessment on file. Scanned pages were
          read with OCR and show their confidence. Each result opens the PDF at the matching passage.
        </p>
      </div>
      <Suspense fallback={<ResultsSkeleton />}>
        <DocumentsSearch searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading documents">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-96 w-full" />
    </div>
  );
}

async function DocumentsSearch({ searchParams }: Pick<PageProps<"/documents">, "searchParams">) {
  const sp = await searchParams;
  const q = first(sp.q).slice(0, 200);
  const folder = first(sp.folder);
  const bridge = first(sp.bridge).toUpperCase();
  const facets = await getDocFacets();

  const filter: SearchFilter = { limit: 100 };
  if (folder === "PUBLIC" || folder === "SIMULATED") filter.source = folder === "PUBLIC" ? "Public" : "Simulated";
  else if (facets.folders.includes(folder)) filter.folder = folder;
  if (facets.bdepts.includes(bridge)) filter.bdept = bridge;

  const { stats } = facets;
  return (
    <>
      <form role="search" action="/documents" className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Text
          <Input name="q" defaultValue={q} placeholder="spall, section loss, bearing…" maxLength={200} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Source
          <NativeSelect name="folder" defaultValue={folder}>
            <NativeSelectOption value="">All documents</NativeSelectOption>
            <NativeSelectOption value="PUBLIC">All public</NativeSelectOption>
            <NativeSelectOption value="SIMULATED">All simulated</NativeSelectOption>
            <NativeSelectOptGroup label="Public">
              {facets.folders
                .filter((f) => f.startsWith("PUBLIC"))
                .map((f) => (
                  <NativeSelectOption key={f} value={f}>
                    {folderLabel(f)}
                  </NativeSelectOption>
                ))}
            </NativeSelectOptGroup>
            <NativeSelectOptGroup label="Simulated">
              {facets.folders
                .filter((f) => f.startsWith("SIMULATED"))
                .map((f) => (
                  <NativeSelectOption key={f} value={f}>
                    {folderLabel(f)} (Simulated)
                  </NativeSelectOption>
                ))}
            </NativeSelectOptGroup>
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Bridge (BR. DEPT. NO.)
          <NativeSelect name="bridge" defaultValue={filter.bdept ?? ""}>
            <NativeSelectOption value="">Any bridge</NativeSelectOption>
            {facets.bdepts.map((b) => (
              <NativeSelectOption key={b} value={b}>
                {b}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit">
          <Search data-icon="inline-start" aria-hidden />
          Search
        </Button>
      </form>

      <p className="text-xs text-muted-foreground">
        <span className="font-mono tabular-nums">{fmt.format(stats.documents)}</span> documents,{" "}
        <span className="font-mono tabular-nums">{fmt.format(stats.textPages)}</span> pages read from the text layer
        and <span className="font-mono tabular-nums">{fmt.format(stats.ocrPages)}</span> by OCR
        {stats.meanOcrConfidence != null && (
          <>
            {" "}
            (mean confidence <span className="font-mono tabular-nums">{stats.meanOcrConfidence}%</span>)
          </>
        )}
        .
      </p>

      {q ? <Results q={q} filter={filter} /> : <DocumentList filter={filter} all={facets.docs} />}
    </>
  );
}

async function Results({ q, filter }: { q: string; filter: SearchFilter }) {
  const { hits, total } = await getDocSearch(q, filter);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold" aria-live="polite">
          {total === 0 ? (
            <>No passages match &ldquo;{q}&rdquo;</>
          ) : (
            <>
              <span className="font-mono tabular-nums">{fmt.format(total)}</span> passage{total === 1 ? "" : "s"} match
              &ldquo;{q}&rdquo;
              {total > hits.length && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  (showing the first <span className="font-mono tabular-nums">{hits.length}</span>)
                </span>
              )}
            </>
          )}
        </CardTitle>
        {total === 0 && (
          <p className="text-sm text-muted-foreground">Try fewer words, or clear the source and bridge filters.</p>
        )}
      </CardHeader>
      {hits.length > 0 && (
        <CardContent>
          <ol className="flex flex-col divide-y">
            {hits.map((h, i) => (
              <li key={`${h.file}-${h.page}-${i}`}>
                <Link
                  href={citationUrl(h)}
                  className="-mx-2 flex flex-col gap-1 rounded-sm px-2 py-2.5 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="text-sm">
                    <Highlighted text={h.snippet} q={q} />
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="truncate font-mono">{baseName(h.file)}</span>
                    <span className="font-mono tabular-nums">p. {h.page}</span>
                    <MethodTag method={h.method} conf={h.conf} />
                    <SourceTag source={h.source} />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </CardContent>
      )}
    </Card>
  );
}

function DocumentList({ filter, all }: { filter: SearchFilter; all: DocEntry[] }) {
  const docs = all.filter(
    (d) =>
      (!filter.bdept || d.bdept === filter.bdept) &&
      (!filter.folder || d.folder === filter.folder) &&
      (!filter.source || d.source === filter.source),
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">
          <span className="font-mono tabular-nums">{docs.length}</span> document{docs.length === 1 ? "" : "s"}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {docs.map((d) => (
            <li key={d.file}>
              <Link
                href={citationUrl({ file: d.file, page: 1 })}
                className="-mx-2 flex flex-wrap items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="min-w-0 truncate font-mono text-xs">{baseName(d.file)}</span>
                <span className="ml-auto flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums">
                    {d.pages} page{d.pages === 1 ? "" : "s"}
                  </span>
                  {d.ocrPages > 0 ? (
                    <MethodTag method="ocr" conf={d.conf} />
                  ) : (
                    <MethodTag method="text" />
                  )}
                  <SourceTag source={d.source} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
