"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  LoaderCircle,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Highlighted } from "@/components/documents/highlighted";
import { MethodTag, SourceTag } from "@/components/documents/tags";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Box, ViewerDoc } from "@/lib/doc-topics";
import { cn } from "@/lib/utils";

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const WORKER_SRC = "/pdfjs/pdf.worker.min.mjs";

interface Props {
  doc: ViewerDoc;
  pdfUrl: string;
  initialPage: number;
  box: Box | null;
  q: string;
}

/** Sub-box of a line for the first match of q, estimated from character offsets. */
function matchBox(line: ViewerDoc["lines"][number][number], q: string): Box | null {
  const [x, y, w, h, text] = line;
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return null;
  const n = Math.max(text.length, 1);
  return [x + (w * i) / n, y, Math.max((w * q.length) / n, 0.01), h];
}

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

export function DocViewer({ doc, pdfUrl, initialPage, box: initialBox, q: rawQ }: Props) {
  const q = rawQ.trim().toLowerCase();
  const pageCount = doc.pages.length;
  const [page, setPage] = useState(() => Math.min(Math.max(initialPage, 1), Math.max(pageCount, 1)));
  const [target, setTarget] = useState<{ page: number; box: Box } | null>(
    initialBox ? { page: Math.min(Math.max(initialPage, 1), Math.max(pageCount, 1)), box: initialBox } : null,
  );
  const [zoom, setZoom] = useState(1);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(true);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [fitWidth, setFitWidth] = useState(0);
  const [pageInput, setPageInput] = useState(String(page));

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetRef = useRef<HTMLDivElement>(null);

  // Load the document once.
  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = WORKER_SRC;
        if (cancelled) return;
        task = pdfjs.getDocument({ url: pdfUrl });
        const loaded = await task.promise;
        if (!cancelled) setPdf(loaded);
      } catch {
        if (!cancelled) setError("The PDF could not be loaded. Use the link above to open the original.");
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [pdfUrl]);

  // Track the available width so zoom 100% fits the page to the pane.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFitWidth(el.clientWidth - 32));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Render the current page.
  useEffect(() => {
    if (!pdf || !canvasRef.current || fitWidth <= 0) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    (async () => {
      setRendering(true);
      const p = await pdf.getPage(page);
      if (cancelled) return;
      const base = p.getViewport({ scale: 1 });
      const scale = (fitWidth / base.width) * zoom;
      const vp = p.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      const canvas = canvasRef.current!;
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${Math.floor(vp.width)}px`;
      canvas.style.height = `${Math.floor(vp.height)}px`;
      task = p.render({
        canvas,
        viewport: vp,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      });
      try {
        await task.promise;
        if (!cancelled) {
          setSize({ w: Math.floor(vp.width), h: Math.floor(vp.height) });
          setRendering(false);
        }
      } catch {
        // cancelled by a newer render
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, page, zoom, fitWidth]);

  // Bring the cited passage into view once the page is drawn.
  useEffect(() => {
    if (!rendering && target?.page === page) {
      targetRef.current?.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    }
  }, [rendering, target, page, size]);

  // Keep the URL shareable.
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("page", String(page));
    if (target && target.page === page) url.searchParams.set("box", target.box.map((v) => v.toFixed(4)).join(","));
    else url.searchParams.delete("box");
    window.history.replaceState(window.history.state, "", url);
  }, [page, target]);

  const goTo = useCallback(
    (n: number) => {
      const next = Math.min(Math.max(n, 1), pageCount);
      setPage(next);
      setPageInput(String(next));
    },
    [pageCount],
  );
  const zoomBy = useCallback((dir: 1 | -1) => {
    setZoom((z) => {
      const i = ZOOMS.findIndex((v) => v >= z - 1e-6);
      return ZOOMS[Math.min(Math.max(i + dir, 0), ZOOMS.length - 1)];
    });
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input")) return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === "j") goTo(page + 1);
    else if (e.key === "ArrowLeft" || e.key === "PageUp" || e.key === "k") goTo(page - 1);
    else if (e.key === "Home") goTo(1);
    else if (e.key === "End") goTo(pageCount);
    else if (e.key === "+" || e.key === "=") zoomBy(1);
    else if (e.key === "-") zoomBy(-1);
    else if (e.key === "0") setZoom(1);
    else return;
    e.preventDefault();
  };

  const lines = useMemo(() => doc.lines[page - 1] ?? [], [doc.lines, page]);
  const info = doc.pages[page - 1];
  const matches = useMemo(
    () => (q ? lines.map((l) => matchBox(l, q)).filter((b): b is Box => b != null) : []),
    [lines, q],
  );
  const activeBox = target?.page === page ? target.box : null;
  const pageMatches = q ? lines.filter((l) => l[4].toLowerCase().includes(q)).length : 0;
  const fileName = doc.file.split("/").pop() ?? doc.file;

  return (
    <div className="flex min-h-0 flex-col gap-3" onKeyDown={onKeyDown}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Document controls">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page">
            <ChevronLeft aria-hidden />
          </Button>
          <form
            className="flex items-center gap-1 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number.parseInt(pageInput, 10);
              if (Number.isFinite(n)) goTo(n);
              else setPageInput(String(page));
            }}
          >
            <label htmlFor="doc-page" className="sr-only">
              Page number
            </label>
            <Input
              id="doc-page"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))}
              onBlur={() => setPageInput(String(page))}
              className="h-7 w-12 text-center font-mono tabular-nums"
            />
            <span className="text-muted-foreground">
              of <span className="font-mono tabular-nums">{pageCount}</span>
            </span>
          </form>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => goTo(page + 1)}
            disabled={page >= pageCount}
            aria-label="Next page"
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => zoomBy(-1)} disabled={zoom <= ZOOMS[0]} aria-label="Zoom out">
            <ZoomOut aria-hidden />
          </Button>
          <span className="w-12 text-center font-mono text-xs tabular-nums" aria-live="polite" aria-label="Zoom level">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => zoomBy(1)}
            disabled={zoom >= ZOOMS[ZOOMS.length - 1]}
            aria-label="Zoom in"
          >
            <ZoomIn aria-hidden />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => setZoom(1)} aria-label="Fit page width">
            <Maximize2 aria-hidden />
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <a
            href={`${pdfUrl}#page=${page}`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ExternalLink data-icon="inline-start" aria-hidden />
            Open original
          </a>
          <a href={pdfUrl} download={fileName} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Download data-icon="inline-start" aria-hidden />
            Download
          </a>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Keys: Left and Right arrows change page, + and − zoom, 0 fits the width.
      </p>

      <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Page */}
        <div
          ref={scrollRef}
          tabIndex={0}
          role="region"
          aria-label={`Page ${page} of ${fileName}`}
          className="relative h-[calc(100svh-15rem)] min-h-96 overflow-auto rounded-md border bg-muted/40 p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {error ? (
            <p className="text-sm text-muted-foreground">{error}</p>
          ) : (
            <div className="relative mx-auto w-fit bg-white shadow-sm">
              <canvas ref={canvasRef} aria-hidden className="block" />
              {size && (
                <div className="pointer-events-none absolute inset-0" aria-hidden>
                  {matches.map((b, i) => (
                    <div
                      key={i}
                      className="absolute rounded-[1px] bg-priority/25"
                      style={{ left: pct(b[0]), top: pct(b[1]), width: pct(b[2]), height: pct(b[3]) }}
                    />
                  ))}
                  {activeBox && (
                    <div
                      ref={targetRef}
                      className="absolute rounded-sm border-2 border-priority bg-priority/15"
                      style={{
                        left: `calc(${pct(activeBox[0])} - 4px)`,
                        top: `calc(${pct(activeBox[1])} - 3px)`,
                        width: `calc(${pct(activeBox[2])} + 8px)`,
                        height: `calc(${pct(activeBox[3])} + 6px)`,
                      }}
                    />
                  )}
                </div>
              )}
              {rendering && (
                <div className="absolute inset-0 flex min-h-40 min-w-40 items-center justify-center" role="status">
                  <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-hidden />
                  <span className="sr-only">Rendering page</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Extracted text */}
        <aside className="flex min-h-0 flex-col gap-2 rounded-md border p-3" aria-label="Extracted text of this page">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">Page {page} text</h2>
            {info && <MethodTag method={info.method} conf={info.conf} />}
            <SourceTag source={doc.source} />
          </div>
          {info?.method === "ocr" && (
            <p className="text-xs text-muted-foreground">
              Read from a scanned image. Words may be wrong; check them against the page.
            </p>
          )}
          {q && (
            <p className="text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">{pageMatches}</span> line{pageMatches === 1 ? "" : "s"} on this
              page match &ldquo;{rawQ.trim()}&rdquo;.
            </p>
          )}
          <ScrollArea className="h-[calc(100svh-22rem)] min-h-64">
            {lines.length === 0 ? (
              <p className="text-sm text-muted-foreground">No text found on this page.</p>
            ) : (
              <ol className="flex flex-col gap-0.5 pr-3">
                {lines.map((l, i) => {
                  const active =
                    activeBox != null && Math.abs(activeBox[1] - l[1]) < 0.002 && Math.abs(activeBox[0] - l[0]) < 0.3;
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => setTarget({ page, box: [l[0], l[1], l[2], l[3]] })}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "w-full rounded-sm px-1.5 py-1 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                          active && "bg-priority/10 ring-1 ring-priority",
                        )}
                      >
                        <Highlighted text={l[4]} q={q} />
                        {l[5] != null && l[5] < 70 && (
                          <span className="ml-1 font-mono text-xs text-muted-foreground">({l[5]}%)</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </ScrollArea>
        </aside>
      </div>
    </div>
  );
}
