"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { isLocale } from "@/lib/i18n/config";
import { currentLocale, setLocale } from "@/lib/i18n/store";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";
import type { ActiveOrganization, Permission, SessionData } from "@/types/auth";

type State =
  | { status: "loading" }
  | { status: "ready"; session: SessionData }
  | { status: "error"; message: string };

interface SessionContextValue {
  session: SessionData;
  organization: ActiveOrganization;
  can: (permission: Permission) => boolean;
  switchOrganization: (organizationId: string) => Promise<void>;
  /** Re-fetch the session (after renaming the business or changing your own role). */
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function loginUrl() {
  const here = window.location.pathname + window.location.search;
  return `/login?next=${encodeURIComponent(here)}`;
}

/**
 * Loads the signed-in user for the dashboard. Children render only once there is a session with
 * an active business; otherwise the user is sent to /login or /onboarding.
 *
 * UI permission checks are for convenience only — the API enforces every permission itself.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });

  // Turns a /auth/me result into state (or a redirect). Shared by the initial load and reload().
  const apply = useCallback(
    (session: SessionData) => {
      if (session.organization) setState({ status: "ready", session });
      else router.replace("/onboarding");
    },
    [router],
  );

  const fail = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) {
        router.replace(loginUrl());
        return;
      }
      setState({
        status: "error",
        message: error instanceof ApiError ? error.message : "Could not load your account.",
      });
    },
    [router],
  );

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    authService.me(controller.signal).then(apply, (error: unknown) => {
      if (!controller.signal.aborted) fail(error);
    });
    return () => controller.abort();
  }, [apply, fail, attempt]);

  const reload = useCallback(async () => {
    try {
      apply(await authService.me());
    } catch (error) {
      fail(error);
    }
  }, [apply, fail]);

  const switchOrganization = useCallback(
    async (organizationId: string) => {
      const session = await authService.switchOrganization(organizationId);
      setState({ status: "ready", session });
      toast.success(`Switched to ${session.organization?.name ?? "business"}`);
      router.refresh();
    },
    [router],
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      // Even if the request fails, leave the app; cookies expire on their own.
    }
    router.replace("/login");
    router.refresh();
  }, [router]);

  // The language saved on the account wins (e.g. when signing in on a new phone).
  const savedLocale = state.status === "ready" ? state.session.user.locale : null;
  useEffect(() => {
    if (isLocale(savedLocale) && savedLocale !== currentLocale()) setLocale(savedLocale);
  }, [savedLocale]);

  const value = useMemo<SessionContextValue | null>(() => {
    if (state.status !== "ready" || !state.session.organization) return null;
    const { session } = state;
    const organization = session.organization!;
    return {
      session,
      organization,
      can: (permission) => organization.permissions.includes(permission),
      switchOrganization,
      reload,
      logout,
    };
  }, [state, switchOrganization, reload, logout]);

  if (state.status === "error") {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <ErrorState
          className="w-full max-w-md"
          message={state.message}
          onRetry={() => {
            setState({ status: "loading" });
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }

  if (!value) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status">
        <Loader2 className="size-6 animate-spin text-brand-blue" aria-hidden />
        <span className="sr-only">Loading your account…</span>
      </div>
    );
  }

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside <SessionProvider>");
  return context;
}
