import { Skeleton } from "@/components/ui/skeleton";

export function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-4 w-80" />
      <Skeleton className="h-40 rounded-lg" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-[1fr_1fr_1fr_0.8fr]">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-44 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-[520px] rounded-lg" />
      <Skeleton className="h-96 rounded-lg" />
    </div>
  );
}
