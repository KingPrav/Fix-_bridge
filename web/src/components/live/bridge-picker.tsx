"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { Box, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConditionBadge } from "@/components/condition-badge";
import type { Condition } from "@/lib/types";

export interface PickerRow {
  id: string;
  rank: number;
  bdept: string;
  town: string;
  road: string;
  feature: string;
  adt: number | null;
  condition: Condition;
}

export function BridgePicker({ bridges }: { bridges: PickerRow[] }) {
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q.trim().toLowerCase());
  const rows = useMemo(
    () =>
      dq
        ? bridges.filter((b) => `${b.id} ${b.bdept} ${b.town} ${b.road} ${b.feature}`.toLowerCase().includes(dq))
        : bridges,
    [bridges, dq],
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by road, town, feature or number"
          aria-label="Search bridges"
          className="pl-8"
        />
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        <span className="font-mono tabular-nums">{rows.length}</span> of{" "}
        <span className="font-mono tabular-nums">{bridges.length}</span> bridges
      </p>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14 text-right text-xs">Rank</TableHead>
              <TableHead className="text-xs">Bridge</TableHead>
              <TableHead className="text-xs">Town</TableHead>
              <TableHead className="text-right text-xs">ADT</TableHead>
              <TableHead className="text-xs">Condition</TableHead>
              <TableHead className="w-32 text-xs">
                <span className="sr-only">Open</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((b) => (
              <TableRow key={b.id} className="h-9">
                <TableCell className="px-3 py-2 text-right font-mono tabular-nums">{b.rank}</TableCell>
                <TableCell className="px-3 py-2">
                  <div className="flex flex-col">
                    <span className="text-sm">
                      {b.road} <span className="text-muted-foreground">over {b.feature}</span>
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">{b.bdept}</span>
                  </div>
                </TableCell>
                <TableCell className="px-3 py-2 text-sm">{b.town}</TableCell>
                <TableCell className="px-3 py-2 text-right font-mono tabular-nums">
                  {b.adt != null ? b.adt.toLocaleString("en-US") : "n/a"}
                </TableCell>
                <TableCell className="px-3 py-2">
                  <ConditionBadge condition={b.condition} />
                </TableCell>
                <TableCell className="px-3 py-2">
                  <Link
                    href={`/live/${encodeURIComponent(b.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Box className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                    Open 3D
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
