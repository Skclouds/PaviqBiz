"use client";

import { ArrowLeft, LogOut, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { Logo } from "@/components/layout/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAdmin } from "@/features/admin/admin-session";
import { cn } from "@/lib/utils";
import { authService } from "@/services/auth-service";

const LINKS = [
  { href: "/admin", label: "Businesses" },
  { href: "/admin/plans", label: "Plans" },
  { href: "/admin/audit", label: "Audit log" },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const { session } = useAdmin();
  const pathname = usePathname();
  const router = useRouter();
  const logout = async () => {
    await authService.logout().catch(() => undefined);
    router.replace("/login");
    router.refresh();
  };

  return (
    <div className="min-h-dvh bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Logo href="/admin" />
          <Badge className="gap-1 bg-brand-navy text-white">
            <ShieldCheck aria-hidden /> Admin · {session.platform_role}
          </Badge>
          <nav aria-label="Admin" className="flex gap-1 text-sm">
            {LINKS.map((link) => {
              const active =
                link.href === "/admin"
                  ? pathname === "/admin" || pathname.startsWith("/admin/businesses")
                  : pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-1.5 hover:bg-muted",
                    active && "bg-brand-tint font-medium text-brand-navy",
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            {session.organization ? (
              <Button variant="ghost" size="sm" asChild>
                <Link href="/dashboard">
                  <ArrowLeft /> Back to the app
                </Link>
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={() => void logout()}>
              <LogOut /> Log out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <p className="text-xs text-muted-foreground">
          PaviqLabs staff only. You can see each business&apos;s plan, usage counts and billing,
          never its customers, sales or money. Every change you make is recorded.
        </p>
        {children}
      </main>
    </div>
  );
}
