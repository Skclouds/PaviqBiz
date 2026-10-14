import { config } from "@/lib/config";
import { tokenStore } from "@/lib/token-store";
import type { ApiSuccess, MobileSession, Session } from "@/lib/types";

/** An error the API returned ({error: {code, message, details}}). The message is meant for people. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The request never got an answer (no connection, server unreachable, timed out). */
export class NetworkError extends Error {
  constructor(readonly reason: "offline" | "timeout") {
    super(reason === "timeout" ? "The server took too long to answer." : "No connection.");
    this.name = "NetworkError";
  }
}

type Query = Record<string, string | number | boolean | undefined>;

interface Options {
  body?: unknown;
  query?: Query;
  /** Send the access token and refresh it once on 401 (default true). */
  auth?: boolean;
  signal?: AbortSignal;
  /** Longer for slow calls (the assistant); default config.requestTimeoutMs. */
  timeoutMs?: number;
}

type SessionListener = (session: Session | null) => void;
let onSession: SessionListener = () => undefined;

/** The auth provider listens here: a refresh brings a fresh session; null = signed out. */
export function setSessionListener(listener: SessionListener): void {
  onSession = listener;
}

function url(path: string, query?: Query): string {
  const qs = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return `${config.apiUrl}${config.apiPrefix}${path}${qs ? `?${qs}` : ""}`;
}

async function send(method: string, path: string, options: Options): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("timeout"), options.timeoutMs ?? config.requestTimeoutMs);
  options.signal?.addEventListener("abort", () => controller.abort(options.signal?.reason));
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const access = options.auth === false ? null : tokenStore.getAccess();
  if (access) headers.Authorization = `Bearer ${access}`;
  try {
    return await fetch(url(path, options.query), {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error; // the caller cancelled: not a network problem
    throw new NetworkError(controller.signal.reason === "timeout" ? "timeout" : "offline");
  } finally {
    clearTimeout(timer);
  }
}

async function parse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string; details?: unknown } })
      ?.error;
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN_ERROR",
      error?.message ?? "Something went wrong. Please try again.",
      error?.details,
    );
  }
  return body as T;
}

/** Stores the tokens of a fresh sign-in or refresh. */
export async function storeTokens(result: MobileSession): Promise<void> {
  tokenStore.setAccess(result.tokens.access_token);
  await tokenStore.setRefresh(result.tokens.refresh_token);
}

let refreshing: Promise<boolean> | null = null;

/**
 * Swaps the refresh token for new tokens. Single-flight: concurrent 401s share one refresh, so
 * the server never sees the same refresh token twice (which it treats as theft and signs out).
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const refreshToken = await tokenStore.getRefresh();
      if (!refreshToken) return false;
      const response = await send("POST", "/auth/mobile/refresh", {
        auth: false,
        body: { refresh_token: refreshToken },
      });
      if (response.status === 401) {
        await tokenStore.clear();
        onSession(null);
        return false;
      }
      const result = await parse<ApiSuccess<MobileSession>>(response);
      await storeTokens(result.data);
      onSession(result.data.session);
      return true;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function request<T>(method: string, path: string, options: Options = {}): Promise<T> {
  let response = await send(method, path, options);
  if (response.status === 401 && options.auth !== false) {
    if (await refreshSession()) response = await send(method, path, options);
  }
  return parse<T>(response);
}

export const api = {
  get: <T>(path: string, options?: Omit<Options, "body">) => request<T>("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: Omit<Options, "body">) =>
    request<T>("POST", path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<Options, "body">) =>
    request<T>("PATCH", path, { ...options, body }),
  delete: <T>(path: string, options?: Omit<Options, "body">) => request<T>("DELETE", path, options),
};
