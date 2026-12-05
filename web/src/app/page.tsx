import { Suspense } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Term } from "@/components/term";
import { ActNow } from "@/components/overview/act-now";
import { BridgeMap, type MapPoint } from "@/components/overview/bridge-map";
import { InspectFirstTable } from "@/components/overview/inspect-first-table";
import { OverviewSkeleton } from "@/components/overview/overview-skeleton";
import { WorkSummary } from "@/components/overview/work-summary";
import { actionBand, urgentFlags } from "@/lib/actions";
import { getBridges, getKpis, parseCluster } from "@/lib/data";

const INSPECT_FIRST = 15;
const TITLE = "Which bridges need attention first";

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4">
          <h1 className="text-xl font-semibold">{TITLE}</h1>
          <OverviewSkeleton />
        </div>
      }
    >
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const cluster = parseCluster((await searchParams).cluster);
  const [bridges, kpis] = await Promise.all([getBridges(cluster), getKpis(cluster)]);

  const points: MapPoint[] = bridges.map((b) => ({
    id: b.id,
    bdept: b.bdept,
    lat: b.lat,
    lon: b.lon,
    adt: b.adt,
    probability: b.model?.probability ?? null,
    actual: b.model?.actual ?? null,
    condition: b.condition,
    town: b.town,
    road: b.facilityCarried,
    action: actionBand(b),
    flags: urgentFlags(b),
  }));
  const where = cluster ?? "Greater Boston and Western MA";

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{TITLE}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          <span className="font-mono tabular-nums">{kpis.total}</span> bridges in {where}, 2025{" "}
          <Term k="NBI" /> snapshot. Read top to bottom: safety items, then the work type for each bridge, then the
          decision tree&apos;s inspection order.{" "}
          <Link href="/model" className="underline underline-offset-4 hover:text-foreground">
            How the model works
          </Link>
        </p>
      </header>
      <ActNow bridges={bridges} />
      <WorkSummary kpis={kpis} bridges={bridges} />
      <Card className="gap-3 rounded-lg px-4 py-4 shadow-none">
        <h2 className="text-sm font-semibold">Where they are</h2>
        <BridgeMap points={points} />
      </Card>
      <Card className="gap-2 rounded-lg py-4 shadow-none">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4">
          <h2 className="text-sm font-semibold">Inspect first</h2>
          <span className="text-xs text-muted-foreground">
            Top <span className="font-mono tabular-nums">{Math.min(INSPECT_FIRST, bridges.length)}</span> by the
            decision tree&apos;s probability of <Term k="Priority Review" />
          </span>
        </div>
        <InspectFirstTable bridges={bridges.slice(0, INSPECT_FIRST)} />
      </Card>
    </div>
  );
}
