import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { api, refreshSession, setSessionListener, storeTokens } from "@/lib/api";
import { clearDocuments } from "@/lib/documents";
import { getCurrentLocale, makeT, setCurrentLocale, type TFunction } from "@/lib/i18n";
import { tokenStore } from "@/lib/token-store";
import type { ApiSuccess, MobileSession, Session } from "@/lib/types";

/**
 * loading      checking the stored sign-in on app start
 * signedOut    no valid sign-in on this device
 * signedIn     session loaded
 * unreachable  a sign-in is stored but the server couldn't be reached (offline): offer retry,
 *              keep the stored credential, show no cached business data
 */
export type AuthStatus = "loading" | "signedOut" | "signedIn" | "unreachable";

interface AuthValue {
  status: AuthStatus;
  session: Session | null;
  t: TFunction;
  login: (email: string, password: string) => Promise<void>;
  /** Creates an account and signs in (no business yet: the next step is createBusiness). */
  signup: (fullName: string, email: string, password: string) => Promise<void>;
  /** Creates a business owned by the signed-in person and switches into it (starts the trial). */
  createBusiness: (name: string) => Promise<void>;
  logout: () => Promise<void>;
  switchBusiness: (organizationId: string) => Promise<Session>;
  retry: () => void;
  /** Where a deep link wanted to go before sign-in (an in-app path only; never tokens). */
  pendingPath: string | null;
  setPendingPath: (path: string | null) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [pendingPath, setPendingPathState] = useState<string | null>(null);
  const userId = useRef<string | null>(null);

  const applySession = useCallback(
    (next: Session | null) => {
      // A different person (or nobody) must never see the previous person's cached data.
      if (!next || next.user.id !== userId.current) {
        queryClient.clear();
        clearDocuments(); // downloaded invoices and receipts too
      }
      userId.current = next?.user.id ?? null;
      setSession(next);
      setStatus(next ? "signedIn" : "signedOut");
    },
    [queryClient],
  );

  /** Exchanges the stored refresh token for a session; resolves to the resulting status. */
  const restore = useCallback(
    (): Promise<AuthStatus> =>
      refreshSession().then(
        (ok) => (ok ? "signedIn" : "signedOut"),
        // Server unreachable: keep the stored refresh token so the person isn't signed out.
        async () => ((await tokenStore.getRefresh()) ? "unreachable" : "signedOut"),
      ),
    [],
  );

  const settle = useCallback(
    (result: AuthStatus) => {
      if (result === "signedOut") applySession(null);
      else if (result === "unreachable") setStatus("unreachable");
      // signedIn: the session listener has already applied it
    },
    [applySession],
  );

  useEffect(() => {
    let active = true;
    setSessionListener(applySession);
    restore().then((result) => {
      if (active) settle(result);
    });
    return () => {
      active = false;
      setSessionListener(() => undefined);
    };
  }, [applySession, restore, settle]);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await api.post<ApiSuccess<MobileSession>>(
        "/auth/mobile/login",
        { email: email.trim(), password },
        { auth: false },
      );
      await storeTokens(result.data);
      applySession(result.data.session);
    },
    [applySession],
  );

  const signup = useCallback(
    async (fullName: string, email: string, password: string) => {
      const result = await api.post<ApiSuccess<MobileSession>>(
        "/auth/mobile/signup",
        { full_name: fullName.trim(), email: email.trim(), password, locale: getCurrentLocale() },
        { auth: false },
      );
      await storeTokens(result.data);
      applySession(result.data.session);
    },
    [applySession],
  );

  const createBusiness = useCallback(
    async (name: string) => {
      await api.post("/organizations", { name: name.trim() });
      // The server switched this session into the new business; load the updated session.
      const me = await api.get<ApiSuccess<Session>>("/auth/me");
      queryClient.clear();
      setSession(me.data);
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    const refreshToken = await tokenStore.getRefresh();
    try {
      // Ends the session on the server too; a failure (offline) must not keep the device signed in.
      await api.post("/auth/mobile/logout", { refresh_token: refreshToken }, { auth: false });
    } catch {
      /* signed out locally regardless */
    }
    await tokenStore.clear();
    setPendingPathState(null);
    applySession(null);
  }, [applySession]);

  const switchBusiness = useCallback(
    async (organizationId: string) => {
      const result = await api.post<ApiSuccess<Session>>("/auth/switch-organization", {
        organization_id: organizationId,
      });
      queryClient.clear(); // one business's numbers never show under another's name
      setSession(result.data);
      return result.data;
    },
    [queryClient],
  );

  const setPendingPath = useCallback((path: string | null) => {
    // Only in-app paths: no schemes, hosts or query strings (which could carry secrets).
    setPendingPathState(path && !path.startsWith("//") && /^\/[\w\-/]*$/.test(path) ? path : null);
  }, []);

  const locale = session?.user.locale ?? "en";
  useEffect(() => setCurrentLocale(locale), [locale]);
  const value = useMemo<AuthValue>(
    () => ({
      status,
      session,
      t: makeT(session?.user.locale ?? "en"),
      login,
      signup,
      createBusiness,
      logout,
      switchBusiness,
      retry: () => {
        setStatus("loading");
        void restore().then(settle);
      },
      pendingPath,
      setPendingPath,
    }),
    [status, session, login, signup, createBusiness, logout, switchBusiness, restore, settle, pendingPath, setPendingPath],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
