"use client";

import { useMemo, useState } from "react";
import { useTable, type SortingState } from "@tanstack/react-table";
import { Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Toggle } from "@/components/ui/toggle";
import { ACTION_BANDS, type ActionBand } from "@/lib/actions";
import { cn } from "@/lib/utils";
import type { Condition } from "@/lib/types";
import { columns, extraColumns, features } from "./columns";
import { downloadCsv } from "./csv";
import type { BridgeRow } from "./row";

const ALL = "all";

const CONDITION_OPTIONS: { value: Condition; label: string }[] = [
  { value: "G", label: "Good" },
  { value: "F", label: "Fair" },
  { value: "P", label: "Poor" },
];

const BAND_OPTIONS = (["cyclical", "condition", "rehab"] as const).map((b) => ({
  value: b,
  label: ACTION_BANDS[b].label,
}));

const getRowId = (r: BridgeRow) => r.id;

export function BridgesTable({ rows, scope }: { rows: BridgeRow[]; scope: string }) {
  const [query, setQuery] = useState("");
  const [town, setTown] = useState<string>(ALL);
  const [condition, setCondition] = useState<Condition | typeof ALL>(ALL);
  const [band, setBand] = useState<ActionBand | typeof ALL>(ALL);
  const [postedOnly, setPostedOnly] = useState(false);
  const [scourOnly, setScourOnly] = useState(false);
  const [waterOnly, setWaterOnly] = useState(false);
  const [moreColumns, setMoreColumns] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([{ id: "probability", desc: true }]);

  const flagCounts = useMemo(
    () => ({
      posted: rows.filter((r) => r.posting).length,
      scour: rows.filter((r) => r.scourCritical).length,
      water: rows.filter((r) => r.overWater).length,
    }),
    [rows],
  );

  const towns = useMemo(() => [...new Set(rows.map((r) => r.town))].sort(), [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (town !== ALL && r.town !== town) return false;
      if (condition !== ALL && r.condition !== condition) return false;
      if (band !== ALL && r.band !== band) return false;
      if (postedOnly && !r.posting) return false;
      if (scourOnly && !r.scourCritical) return false;
      if (waterOnly && !r.overWater) return false;
      if (!q) return true;
      return [r.bdept, r.bin, r.id, r.town, r.road, r.feature].some((f) => f.toLowerCase().includes(q));
    });
  }, [rows, query, town, condition, band, postedOnly, scourOnly, waterOnly]);

  const visibleColumns = useMemo(() => (moreColumns ? [...columns, ...extraColumns] : columns), [moreColumns]);

  const table = useTable({
    features,
    columns: visibleColumns,
    data: filtered,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId,
  });

  const filtersActive =
    query !== "" || town !== ALL || condition !== ALL || band !== ALL || postedOnly || scourOnly || waterOnly;
  const clearFilters = () => {
    setQuery("");
    setTown(ALL);
    setCondition(ALL);
    setBand(ALL);
    setPostedOnly(false);
    setScourOnly(false);
    setWaterOnly(false);
  };

  const exportCsv = () => {
    const slug = scope.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const date = new Date().toISOString().slice(0, 10);
    downloadCsv(
      table.getRowModel().rows.map((r) => r.original),
      `bridgewatch-${slug}-${date}.csv`,
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            strokeWidth={1.75}
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="BR. DEPT. NO., BIN, town, road, feature"
            aria-label="Search bridges"
            className="h-8 pl-8"
          />
        </div>
        <Select value={town} onValueChange={setTown}>
          <SelectTrigger aria-label="Town" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All towns</SelectItem>
            {towns.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={condition} onValueChange={(v) => setCondition(v as Condition | typeof ALL)}>
          <SelectTrigger aria-label="Good, Fair or Poor" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Good, Fair, Poor</SelectItem>
            {CONDITION_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={band} onValueChange={(v) => setBand(v as ActionBand | typeof ALL)}>
          <SelectTrigger aria-label="FHWA action band" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All action bands</SelectItem>
            {BAND_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Toggle
          variant="outline"
          pressed={postedOnly}
          onPressedChange={setPostedOnly}
          disabled={flagCounts.posted === 0 && !postedOnly}
        >
          Posted or closed <span className="font-mono text-muted-foreground tabular-nums">{flagCounts.posted}</span>
        </Toggle>
        <Toggle
          variant="outline"
          pressed={scourOnly}
          onPressedChange={setScourOnly}
          disabled={flagCounts.scour === 0 && !scourOnly}
        >
          Scour critical <span className="font-mono text-muted-foreground tabular-nums">{flagCounts.scour}</span>
        </Toggle>
        <Toggle
          variant="outline"
          pressed={waterOnly}
          onPressedChange={setWaterOnly}
          disabled={flagCounts.water === 0 && !waterOnly}
        >
          Over water <span className="font-mono text-muted-foreground tabular-nums">{flagCounts.water}</span>
        </Toggle>
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          <span className="font-mono text-foreground tabular-nums">{filtered.length}</span> of{" "}
          <span className="font-mono tabular-nums">{rows.length}</span> bridges
        </p>
        <div className="ml-auto flex items-center gap-2">
          <Toggle variant="outline" pressed={moreColumns} onPressedChange={setMoreColumns}>
            More columns
          </Toggle>
          <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download className="size-4" strokeWidth={1.75} aria-hidden />
            Export CSV
          </Button>
        </div>
      </div>

      <div className="rounded-lg border bg-card [&>[data-slot=table-container]]:max-h-[calc(100svh-13rem)] [&>[data-slot=table-container]]:overflow-y-auto">
        <Table className="tabular-nums">
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}
                      className={cn(
                        "h-auto px-3 py-2 align-bottom text-xs font-medium text-muted-foreground",
                        header.column.columnDef.meta?.numeric && "text-right",
                      )}
                    >
                      {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cn("px-3 py-1.5", cell.column.columnDef.meta?.numeric && "text-right")}
                    >
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumns.length} className="h-24 text-center text-muted-foreground">
                  No bridges match these filters.{" "}
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
