"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  CalendarClock,
  HandCoins,
  Shirt,
  Inbox,
  Landmark,
  Upload,
  ShieldCheck,
} from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

const navItems = [
  { href: "/dashboard", label: "Tableau de bord", icon: LayoutDashboard },
  { href: "/demandes", label: "À valider", icon: Inbox },
  { href: "/joueurs", label: "Joueurs", icon: Users },
  { href: "/echeancier", label: "Échéancier", icon: CalendarClock },
  { href: "/prelevements", label: "Paiements en ligne", icon: Landmark },
  { href: "/defraiements", label: "Défraiements", icon: HandCoins },
  { href: "/equipement", label: "Équipement", icon: Shirt },
];

const adminItems = [
  { href: "/import", label: "Import", icon: Upload },
  { href: "/users", label: "Utilisateurs", icon: ShieldCheck },
];

export function AppSidebar({
  isAdmin,
  pendingCount = 0,
}: {
  isAdmin: boolean;
  /** Demandes des familles en attente de validation. */
  pendingCount?: number;
}) {
  const pathname = usePathname();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <Image
            src="/logo.png"
            alt="Logo du club"
            width={28}
            height={34}
            className="shrink-0"
          />
          <span className="font-heading text-sm font-semibold text-sidebar-foreground group-data-[collapsible=icon]:hidden">
            Suivi des licences
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    render={<Link href={item.href} />}
                    isActive={pathname.startsWith(item.href)}
                    tooltip={item.label}
                  >
                    <item.icon />
                    <span>{item.label}</span>
                    {item.href === "/demandes" && pendingCount > 0 && (
                      <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-xs font-medium text-white group-data-[collapsible=icon]:hidden">
                        {pendingCount}
                      </span>
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {isAdmin && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {adminItems.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      render={<Link href={item.href} />}
                      isActive={pathname.startsWith(item.href)}
                      tooltip={item.label}
                    >
                      <item.icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarFooter />
    </Sidebar>
  );
}
