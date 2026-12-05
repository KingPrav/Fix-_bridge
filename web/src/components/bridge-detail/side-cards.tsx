import { CloudRain, ExternalLink, FileText } from "lucide-react";
import { SimulatedTag } from "@/components/condition-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { InspectionReport, StormEvent } from "@/lib/types";
import { formatDate, formatMonth } from "./format";

const iconCls = "size-4 shrink-0 text-muted-foreground";

function PublicTag() {
  return (
    <span className="inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs text-muted-foreground">
      Public
    </span>
  );
}

export function ReportsCard({ reports }: { reports: InspectionReport[] }) {
  const sorted = [...reports].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Inspection reports</CardTitle>
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground">No inspection reports on file for this bridge.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {sorted.map((r) => (
              <li key={r.file}>
                <a
                  href={r.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-2 py-2 text-sm hover:bg-muted/50"
                >
                  <FileText className={iconCls} strokeWidth={1.75} aria-hidden />
                  <span className="font-mono tabular-nums">{formatDate(r.date)}</span>
                  <span className="capitalize">{r.kind}</span>
                  <span className="ml-auto flex items-center gap-2">
                    {r.source === "Simulated" ? <SimulatedTag /> : <PublicTag />}
                    <ExternalLink className={iconCls} strokeWidth={1.75} aria-label="Opens PDF in a new tab" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function StormsCard({ storms, since }: { storms: StormEvent[]; since: string | null }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Storms since last inspection</CardTitle>
        <p className="text-xs text-muted-foreground">
          Flood, flash flood and heavy rain events in the county since {formatMonth(since)}.
        </p>
      </CardHeader>
      <CardContent>
        {storms.length === 0 ? (
          <p className="text-sm text-muted-foreground">None recorded.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {storms.slice(0, 8).map((s) => (
              <li key={s.id} className="flex flex-col gap-0.5 py-2">
                <div className="flex items-center gap-2 text-sm">
                  <CloudRain className={iconCls} strokeWidth={1.75} aria-hidden />
                  <span className="font-mono tabular-nums">{formatDate(s.date)}</span>
                  <span>{s.type}</span>
                </div>
                <p className="text-xs text-muted-foreground">{s.zone}</p>
              </li>
            ))}
            {storms.length > 8 && (
              <li className="pt-2 text-xs text-muted-foreground">{storms.length - 8} more events</li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
