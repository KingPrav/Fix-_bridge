"use client";

import Link from "next/link";
import {
  createColumnHelper,
  createSortedRowModel,
  metaHelper,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_text,
  tableFeatures,
  type Column,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { ConditionBadge, SimulatedTag } from "@/components/condition-badge";
import { Term } from "@/components/term";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ACTION_BANDS } from "@/lib/actions";
import { formatProbability } from "@/lib/priority";
import { cn } from "@/lib/utils";
import type { BridgeRow } from "./row";

/** Rows ranked this high get the single "needs attention" accent. */
export const ATTENTION_RANK = 10;

export const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
  columnMeta: metaHelper<{ numeric?: boolean }>(),
});

type Features = typeof features;
const helper = createColumnHelper<Features, BridgeRow>();

const CONDITION_ORDER = { P: 0, F: 1, G: 2 } as const;
const fmt = new Intl.NumberFormat("en-US");

function SortHeader<TValue>({
  column,
  children,
  sub,
}: {
  column: Column<Features, BridgeRow, TValue>;
  children: React.ReactNode;
  /** Second header line: NBI item numbers or source, outside the sort button so tooltips work. */
  sub?: React.ReactNode;
}) {
  const dir = column.getIsSorted();
  const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
  const numeric = column.columnDef.meta?.numeric;
  return (
    <div className={cn("flex flex-col gap-0.5", numeric ? "items-end" : "items-start")}>
      <button
        type="button"
        onClick={column.getToggleSortingHandler()}
        className={cn(
          "-mx-1 inline-flex items-center gap-1 rounded-sm px-1 py-0.5 whitespace-nowrap hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
          numeric && "flex-row-reverse",
          dir && "text-foreground",
        )}
      >
        {children}
        <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      </button>
      {sub && <span className="font-normal whitespace-nowrap">{sub}</span>}
    </div>
  );
}

const rating = (v: number | undefined) => (v == null ? "N" : String(v));

const BAND_ORDER = { rehab: 0, condition: 1, cyclical: 2 } as const;

function BandCell({ band }: { band: BridgeRow["band"] }) {
  const b = ACTION_BANDS[band];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="cursor-help whitespace-nowrap focus-visible:underline">
          {b.short}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-xs">
        <p className="font-medium">{b.label}</p>
        <p>{b.nbi}. {b.examples}.</p>
      </TooltipContent>
    </Tooltip>
  );
}

const bridgeColumn = helper.accessor("bdept", {
  id: "bridge",
  header: ({ column }) => (
    <SortHeader column={column} sub={<><Term k="BR. DEPT. NO." /> · <Term k="BIN" /></>}>
      Bridge
    </SortHeader>
  ),
  cell: ({ row }) => (
    <Link
      href={`/bridges/${encodeURIComponent(row.original.id)}`}
      className="font-mono whitespace-nowrap underline-offset-4 hover:underline focus-visible:underline"
    >
      {row.original.bdept}
      <span className="text-muted-foreground"> · {row.original.bin}</span>
    </Link>
  ),
});

export const columns = helper.columns([
  bridgeColumn,
  helper.accessor("probability", {
    sortUndefined: "last",
    sortDescFirst: true,
    // Ties (same tree leaf) fall back to evidence points, matching the server order.
    sortFn: (a, b) =>
      (a.original.probability ?? -1) - (b.original.probability ?? -1) || a.original.score - b.original.score,
    header: ({ column }) => (
      <SortHeader column={column} sub="Decision tree">
        Priority %
      </SortHeader>
    ),
    cell: ({ row }) => {
      const { probability, rank } = row.original;
      const top = rank <= ATTENTION_RANK;
      return (
        <span
          className={cn("inline-block border-l-2 pl-2 font-mono", top ? "border-priority" : "border-transparent")}
          title={`Rank ${rank}`}
        >
          {formatProbability(probability)}
          {top && <span className="sr-only">, top {ATTENTION_RANK} priority</span>}
        </span>
      );
    },
    meta: { numeric: true },
  }),
  helper.accessor("town", {
    header: ({ column }) => <SortHeader column={column}>Town</SortHeader>,
    cell: ({ getValue }) => <span className="whitespace-nowrap">{getValue()}</span>,
  }),
  helper.accessor("road", {
    id: "facility",
    header: ({ column }) => (
      <SortHeader column={column} sub="Items 7 / 6A">
        Facility carried / Feature intersected
      </SortHeader>
    ),
    cell: ({ row }) => (
      <div className="flex max-w-64 flex-col leading-tight">
        <span className="truncate" title={row.original.road}>
          {row.original.road}
        </span>
        <span className="truncate text-xs text-muted-foreground" title={row.original.feature}>
          {row.original.feature}
        </span>
      </div>
    ),
  }),
  helper.accessor("condition", {
    header: ({ column }) => (
      <SortHeader column={column} sub={<Term k="Good / Fair / Poor">FHWA class</Term>}>
        Good / Fair / Poor
      </SortHeader>
    ),
    sortFn: (a, b) => CONDITION_ORDER[a.original.condition] - CONDITION_ORDER[b.original.condition],
    cell: ({ getValue }) => <ConditionBadge condition={getValue()} />,
  }),
  helper.accessor(
    (r) => {
      const vals = [r.deck, r.superstructure, r.substructure].filter((v): v is number => v != null);
      return vals.length ? Math.min(...vals) : undefined;
    },
    {
      id: "ratings",
      sortUndefined: "last",
      header: ({ column }) => (
        <SortHeader
          column={column}
          sub={
            <span className="font-mono">
              <Term k="Item 58">58</Term> · <Term k="Item 59">59</Term> · <Term k="Item 60">60</Term>
            </span>
          }
        >
          <span title="Sorts by the lowest of the three">Deck · Super · Sub</span>
        </SortHeader>
      ),
      cell: ({ row }) => {
        const r = row.original;
        return (
          <span
            className="font-mono whitespace-nowrap"
            aria-label={`Deck ${rating(r.deck)}, superstructure ${rating(r.superstructure)}, substructure ${rating(r.substructure)}`}
          >
            {rating(r.deck)} · {rating(r.superstructure)} · {rating(r.substructure)}
          </span>
        );
      },
    },
  ),
  helper.accessor("band", {
    header: ({ column }) => (
      <SortHeader column={column} sub="FHWA">
        Action band
      </SortHeader>
    ),
    sortFn: (a, b) => BAND_ORDER[a.original.band] - BAND_ORDER[b.original.band],
    cell: ({ getValue }) => <BandCell band={getValue()} />,
  }),
  helper.accessor("posting", {
    sortUndefined: "last",
    header: ({ column }) => (
      <SortHeader column={column} sub={<Term k="Item 41" />}>
        Posting
      </SortHeader>
    ),
    cell: ({ getValue }) => {
      const v = getValue();
      return v ? <span className="whitespace-nowrap font-medium">{v}</span> : null;
    },
  }),
  helper.accessor("actual", {
    sortUndefined: "last",
    sortDescFirst: true,
    header: ({ column }) => (
      <SortHeader column={column} sub={<Term k="Priority Review">On real ratings</Term>}>
        Rule met
      </SortHeader>
    ),
    cell: ({ getValue }) => {
      const v = getValue();
      return (
        <span className={cn("text-xs whitespace-nowrap", v === 1 ? "font-medium" : "text-muted-foreground")}>
          {v == null ? "—" : v === 1 ? "Yes" : "No"}
        </span>
      );
    },
  }),
  helper.accessor("adt", {
    sortUndefined: "last",
    sortDescFirst: true,
    header: ({ column }) => (
      <SortHeader column={column} sub={<Term k="ADT">Item 29</Term>}>
        ADT
      </SortHeader>
    ),
    cell: ({ getValue }) => {
      const v = getValue();
      return <span className="font-mono">{v == null ? "—" : fmt.format(v)}</span>;
    },
    meta: { numeric: true },
  }),
  helper.accessor("yearBuilt", {
    sortUndefined: "last",
    header: ({ column }) => (
      <SortHeader column={column} sub="Item 27">
        Year built
      </SortHeader>
    ),
    cell: ({ getValue }) => <span className="font-mono">{getValue() ?? "—"}</span>,
    meta: { numeric: true },
  }),
  helper.accessor("openWorkOrders", {
    sortDescFirst: true,
    header: ({ column }) => (
      <SortHeader column={column} sub={<SimulatedTag className="py-0" />}>
        Open WOs
      </SortHeader>
    ),
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
    meta: { numeric: true },
  }),
]);

/** Shown behind the "More columns" toggle. */
export const extraColumns = helper.columns([
  helper.accessor("score", {
    id: "evidence",
    sortDescFirst: true,
    header: ({ column }) => (
      <SortHeader column={column} sub="Checklist, secondary">
        <span title="Evidence checklist points (Poor rating, posting, scour, age, traffic). Secondary to the model.">
          Evidence pts
        </span>
      </SortHeader>
    ),
    cell: ({ getValue }) => <span className="font-mono text-muted-foreground">{getValue()}</span>,
    meta: { numeric: true },
  }),
]);
