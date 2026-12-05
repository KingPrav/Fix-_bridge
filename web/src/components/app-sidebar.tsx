"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Box, FileSearch, GitBranch, LayoutDashboard, ListChecks, TableProperties } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

const NAV = [
  { href: "/", label: "Overview", Icon: LayoutDashboard },
  { href: "/bridges", label: "Bridges", Icon: TableProperties },
  { href: "/workflows", label: "Workflows", Icon: ListChecks },
  { href: "/live", label: "Work zone 3D", Icon: Box },
  { href: "/documents", label: "Documents", Icon: FileSearch },
  { href: "/model", label: "Model", Icon: GitBranch },
];

/** usePathname is request data under cacheComponents, so it must sit inside Suspense. */
function ActiveNavMenu() {
  return <NavMenu pathname={usePathname()} />;
}

function NavMenu({ pathname }: { pathname: string | null }) {
  return (
    <SidebarMenu>
      {NAV.map(({ href, label, Icon }) => {
        const active = pathname != null && (href === "/" ? pathname === "/" : pathname.startsWith(href));
        return (
          <SidebarMenuItem key={href}>
            <SidebarMenuButton asChild isActive={active} tooltip={label}>
              <Link href={href}>
                <Icon aria-hidden />
                <span>{label}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

export function AppSidebar() {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex flex-col px-2 py-1.5 group-data-[collapsible=icon]:hidden">
          <span className="text-sm font-semibold">BridgeWatch MA</span>
          <span className="text-xs text-muted-foreground">200 bridges · NBI 2025</span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <Suspense fallback={<NavMenu pathname={null} />}>
            <ActiveNavMenu />
          </Suspense>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 pb-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
          Hackathon exercise on public and simulated data. Not an official MassDOT record.
        </p>
      </SidebarFooter>
    </Sidebar>
  );
}
