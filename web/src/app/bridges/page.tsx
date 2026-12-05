import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BridgesTable } from "@/components/bridges-table/bridges-table";
import { toBridgeRows } from "@/components/bridges-table/row";
import { Skeleton } from "@/components/ui/skeleton";
import { getBridges, parseCluster } from "@/lib/data";

export const metadata: Metadata = { title: "Bridges · BridgeWatch MA" };

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export default function BridgesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="flex flex-col gap-4">
      <Suspense fallback={<BridgesFallback />}>
        <BridgesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function BridgesContent({ searchParams }: { searchParams: SearchParams }) {
  const cluster = parseCluster((await searchParams).cluster);
  const rows = toBridgeRows(await getBridges(cluster));
  const scope = cluster ?? "All regions";
  return (
    <>
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <h1 className="text-xl font-semibold">Bridges</h1>
          <span className="text-sm text-muted-foreground">{scope}</span>
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Sorted by priority %, the decision tree&apos;s estimate that a bridge meets the Priority Review rule. Use
          it to order reviews. The engineer decides the work. Action band is the FHWA work type for the
          lowest of Items 58 to 60.{" "}
          <Link href="/model" className="underline underline-offset-4 hover:text-foreground">
            How the model works
          </Link>
        </p>
      </div>
      <BridgesTable key={scope} rows={rows} scope={scope} />
    </>
  );
}

function BridgesFallback() {
  return (
    <>
      <h1 className="text-xl font-semibold">Bridges</h1>
      <Skeleton className="h-8 w-full max-w-xl" />
      <Skeleton className="h-[60svh] w-full rounded-lg" />
    </>
  );
}
