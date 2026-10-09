"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Logo } from "@/components/layout/logo";
import { dashboardNav } from "@/components/layout/nav-items";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useSession } from "@/features/auth/session-provider";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = useSession();
  const { t } = useT();
  const items = dashboardNav.filter((item) => !item.permission || can(item.permission));

  return (
    <nav className="flex flex-col gap-1" aria-label={t("nav.main")}>
      {items.map(({ labelKey, href, icon: Icon, comingSoon }) => {
        const label = t(labelKey);
        if (comingSoon) {
          return (
            <span
              key={href}
              aria-disabled
              className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/40"
            >
              <Icon className="size-4" aria-hidden />
              {label}
              <span className="ml-auto rounded-full border border-sidebar-border px-2 py-0.5 text-[10px] tracking-wide uppercase">
                {t("nav.soon")}
              </span>
            </span>
          );
        }
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-sidebar-primary text-sidebar-primary-foreground"
                : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

interface AppShellProps {
  children: ReactNode;
  /** Right side of the top bar (e.g. the account menu). */
  headerActions?: ReactNode;
}

/** Authenticated app frame: fixed navy sidebar on desktop, slide-over menu on mobile. */
export function AppShell({ children, headerActions }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { t } = useT();

  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-64 shrink-0 flex-col gap-6 bg-sidebar p-4 lg:flex print:hidden">
        <Logo href="/dashboard" variant="light" className="px-2 pt-2" />
        <SidebarNav />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur sm:px-6 lg:px-8 print:hidden">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("nav.openMenu")}
                className="lg:hidden"
              >
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="w-72 border-none bg-sidebar p-4 [&>button]:bg-transparent! [&>button]:text-sidebar-foreground"
            >
              <SheetTitle className="sr-only">{t("nav.navigation")}</SheetTitle>
              <Logo href="/dashboard" variant="light" className="mb-6 px-2 pt-2" />
              <SidebarNav onNavigate={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>
          <Logo href="/dashboard" className="lg:hidden" />
          <div className="ml-auto">{headerActions}</div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
