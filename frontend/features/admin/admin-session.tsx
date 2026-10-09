"use client";

import { Loader2, ShieldOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

import { ErrorState } from "@/components/common/error-state";
import { Button } from "@/components/ui/button";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";
import type { PlatformPermission } from "@/types/admin";
import type { SessionData } from "@/types/auth";

interface AdminContextValue {
  session: SessionData;
  can: (permission: PlatformPermission) => boolean;
}

const AdminContext = createContext<AdminContextValue | null>(null);

/**
 * The admin console (Phase 19) is for PaviqLabs staff only. This gate is a convenience: every
 * admin API call is checked on the server, which answers 404 to anyone else.
 */
export function AdminGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const me = useApiResource(authService.me);
  const unauthenticated = me.error instanceof ApiError && me.error.status === 401;

  useEffect(() => {
    if (unauthenticated) router.replace(`/login?next=${encodeURIComponent("/admin")}`);
  }, [unauthenticated, router]);

  const value = useMemo<AdminContextValue | null>(() => {
    if (!me.data?.platform_role) return null;
    const permissions = me.data.platform_permissions;
    return { session: me.data, can: (p) => permissions.includes(p) };
  }, [me.data]);

  if (me.error && !unauthenticated) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <ErrorState className="w-full max-w-md" onRetry={me.reload} />
      </div>
    );
  }
  if (!me.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status">
        <Loader2 className="size-6 animate-spin text-brand-blue" aria-hidden />
        <span className="sr-only">Loading…</span>
      </div>
    );
  }
  if (!value) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
        <ShieldOff className="size-10 text-muted-foreground" aria-hidden />
        <h1 className="text-xl font-semibold text-brand-navy">This page isn&apos;t available</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          It doesn&apos;t exist, or your account doesn&apos;t have access to it.
        </p>
        <Button asChild>
          <Link href="/dashboard">Go to your dashboard</Link>
        </Button>
      </div>
    );
  }
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminContextValue {
  const context = useContext(AdminContext);
  if (!context) throw new Error("useAdmin must be used inside <AdminGate>");
  return context;
}
