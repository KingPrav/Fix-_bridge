import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@/components/ui/skeleton";
import { BridgePicker } from "@/components/live/bridge-picker";
import { getBridges } from "@/lib/data";

export const metadata: Metadata = { title: "Work zone 3D · BridgeWatch MA" };

export default function LiveIndex() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">Work zone 3D</h1>
        <p className="text-sm text-muted-foreground">
          Pick a bridge to see a lane closure on a 3D model of it, the traffic it carries hour by hour, and whether the
          bridge plus its detour can hold that traffic. Bridges are listed in priority order.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <List />
      </Suspense>
    </div>
  );
}

async function List() {
  const bridges = await getBridges();
  return (
    <BridgePicker
      bridges={bridges.map((b, i) => ({
        id: b.id,
        rank: i + 1,
        bdept: b.bdept,
        town: b.town,
        road: b.facilityCarried,
        feature: b.featureCrossed,
        adt: b.adt,
        condition: b.condition,
      }))}
    />
  );
}
