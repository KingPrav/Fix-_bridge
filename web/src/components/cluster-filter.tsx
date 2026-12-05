"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const OPTIONS = [
  { value: "all", label: "All" },
  { value: "Greater Boston", label: "Greater Boston" },
  { value: "Western MA", label: "Western MA" },
];

/** Cluster filter kept in the URL (?cluster=...), shared by every page. */
export function ClusterFilter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get("cluster") ?? "all";

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={current}
      aria-label="Region"
      onValueChange={(v) => {
        if (!v) return;
        const next = new URLSearchParams(params);
        if (v === "all") next.delete("cluster");
        else next.set("cluster", v);
        const qs = next.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      }}
    >
      {OPTIONS.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} className="px-3 text-xs">
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
