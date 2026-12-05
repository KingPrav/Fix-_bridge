import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkZoneView, type Initial } from "@/components/live/work-zone-view";
import { CLOSURES, DAYS } from "@/components/live/options";
import { getBridgeDetail } from "@/lib/data";

function decodeId(raw: string) {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function parseInitial(sp: Record<string, string | string[] | undefined>): Initial {
  const closure = CLOSURES.find((c) => c.value === first(sp.closure))?.value ?? "one-lane";
  const day = DAYS.find((d) => d.value === first(sp.day))?.value ?? "weekday";
  const h = Number(first(sp.hour));
  return { closure, day, hour: Number.isInteger(h) && h >= 0 && h <= 23 ? h : 8 };
}

export async function generateMetadata({ params }: PageProps<"/live/[id]">): Promise<Metadata> {
  const detail = await getBridgeDetail(decodeId((await params).id));
  if (!detail) return { title: "Bridge not found · BridgeWatch MA" };
  return { title: `Work zone 3D · ${detail.bridge.facilityCarried} (${detail.bridge.bdept}) · BridgeWatch MA` };
}

// params and searchParams are request data: read them inside Suspense.
export default function LivePage({ params, searchParams }: PageProps<"/live/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="-mx-6 -my-5 h-[calc(100svh-3rem)] rounded-none" />}>
      <Live params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Live({ params, searchParams }: Pick<PageProps<"/live/[id]">, "params" | "searchParams">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const detail = await getBridgeDetail(decodeId(id));
  if (!detail) notFound();
  const b = detail.bridge;
  return (
    <WorkZoneView
      initial={parseInitial(sp)}
      fallback={{
        id: b.id,
        name: `${b.facilityCarried} over ${b.featureCrossed}`,
        bdept: b.bdept,
        town: b.town,
        center: [b.lon, b.lat],
      }}
    />
  );
}
