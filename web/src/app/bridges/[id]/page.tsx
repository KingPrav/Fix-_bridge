import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { BridgeHeader } from "@/components/bridge-detail/bridge-header";
import { DecisionTreeCard } from "@/components/bridge-detail/decision-tree-card";
import { EvidenceCard } from "@/components/bridge-detail/evidence-card";
import { ElementConditionChart } from "@/components/bridge-detail/element-condition-chart";
import { RatingHistoryChart } from "@/components/bridge-detail/rating-history-chart";
import { ConditionSummary } from "@/components/bridge-detail/condition-summary";
import { getNbiExtra } from "@/components/bridge-detail/nbi-extra";
import { RecommendedWork } from "@/components/bridge-detail/recommended-work";
import { ReportsCard, StormsCard } from "@/components/bridge-detail/side-cards";
import { WorkOrdersCard } from "@/components/bridge-detail/work-orders-card";
import { getAllBridgeIds, getBridgeDetail } from "@/lib/data";

export async function generateStaticParams() {
  const ids = await getAllBridgeIds();
  return ids.map((id) => ({ id }));
}

function decodeId(raw: string) {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export async function generateMetadata({ params }: PageProps<"/bridges/[id]">): Promise<Metadata> {
  const detail = await getBridgeDetail(decodeId((await params).id));
  if (!detail) return { title: "Bridge not found · BridgeWatch MA" };
  const b = detail.bridge;
  return { title: `${b.facilityCarried} over ${b.featureCrossed} (${b.bdept}) · BridgeWatch MA` };
}

// params is URL data: read it inside Suspense so the route's App Shell stays shared across links.
export default function BridgePage({ params }: PageProps<"/bridges/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <BridgeDetail params={params} />
    </Suspense>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading bridge">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-96 w-full" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-80" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-64" />
          <Skeleton className="h-40" />
        </div>
      </div>
    </div>
  );
}

async function BridgeDetail({ params }: Pick<PageProps<"/bridges/[id]">, "params">) {
  const detail = await getBridgeDetail(decodeId((await params).id));
  if (!detail) notFound();
  const { bridge, prediction, leaf, history, elements, workOrders, storms, reports, citations } = detail;
  const extra = await getNbiExtra(bridge.id);

  return (
    <div className="flex flex-col gap-4">
      <BridgeHeader bridge={bridge} extra={extra} />
      <ConditionSummary bridge={bridge} />
      <RecommendedWork bridge={bridge} elements={elements} extra={extra} citations={citations} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <DecisionTreeCard prediction={prediction} leaf={leaf} />
          <EvidenceCard bridge={bridge} citations={citations} />

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">Rating history (Items 58, 59, 60)</CardTitle>
              <p className="text-xs text-muted-foreground">
                NBI deck, superstructure and substructure ratings by year, 0 to 9. Substructure is the dashed line.
              </p>
            </CardHeader>
            <CardContent>
              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground">No NBI rating history on file for this bridge.</p>
              ) : (
                <RatingHistoryChart history={history} />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">Element condition states</CardTitle>
              {elements.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Share of each element&apos;s quantity in CS1 to CS4, worst first. The number at the end is the CS3
                  plus CS4 share.
                </p>
              )}
            </CardHeader>
            <CardContent>
              {elements.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No element data for this bridge. FHWA element data covers National Highway System bridges only
                  (104 of the 200 here).
                </p>
              ) : (
                <ElementConditionChart elements={elements} />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <ReportsCard reports={reports} />
          <StormsCard storms={storms} since={bridge.lastInspection} />
        </div>
      </div>

      <WorkOrdersCard workOrders={workOrders} />
    </div>
  );
}
