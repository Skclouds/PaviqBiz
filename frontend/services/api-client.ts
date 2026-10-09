/**
 * The single place the frontend talks to the FastAPI backend.
 *
 * Handles base URL, credentials (HTTP-only cookies), JSON encoding, timeouts and turning every
 * failure into an ApiError with a user-safe message. Feature services build on `api.*`;
 * components never call fetch() directly.
 */
import { appConfig } from "@/lib/config";
import type { ApiErrorBody } from "@/types/api";

export const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";
const DEFAULT_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Don't try to refresh the session on 401 (used by the auth endpoints themselves). */
  skipAuthRefresh?: boolean;
}

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return `${appConfig.apiBaseUrl}${path}${qs ? `?${qs}` : ""}`;
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const error = (value as { error: unknown }).error;
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string" &&
    typeof (error as { message?: unknown }).message === "string"
  );
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function send(method: HttpMethod, path: string, options: RequestOptions): Promise<Response> {
  const { query, body, headers, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });

  try {
    return await fetch(buildUrl(path, query), {
      method,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new ApiError(0, "TIMEOUT", "The server took too long to respond. Please try again.");
    }
    if (signal?.aborted) throw error; // caller cancelled; let them handle it
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Could not reach PaviqBiz. Check your connection and try again.",
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

export const REFRESH_PATH = "/api/v1/auth/refresh";

// One refresh at a time: concurrent 401s all wait for the same attempt.
let refreshInFlight: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshInFlight ??= send("POST", REFRESH_PATH, {})
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

export async function request<T>(
  method: HttpMethod,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  let response = await send(method, path, options);

  // Access tokens are short-lived: on 401, refresh the session once and retry.
  if (response.status === 401 && !options.skipAuthRefresh && (await refreshSession())) {
    response = await send(method, path, options);
  }

  const payload = await parseBody(response);

  if (!response.ok) {
    if (isApiErrorBody(payload)) {
      const { code, message, details } = payload.error;
      throw new ApiError(response.status, code, message, details);
    }
    throw new ApiError(response.status, "HTTP_ERROR", GENERIC_ERROR_MESSAGE);
  }

  return payload as T;
}

/**
 * Downloads a file (e.g. a CSV report) with the same session refresh and error handling as
 * JSON requests. The filename comes from Content-Disposition when the server sends one.
 */
export async function download(
  path: string,
  options: Omit<RequestOptions, "body"> = {},
): Promise<{ blob: Blob; filename: string | null }> {
  const opts = { timeoutMs: 60_000, ...options, headers: { Accept: "*/*", ...options.headers } };
  let response = await send("GET", path, opts);
  if (response.status === 401 && !options.skipAuthRefresh && (await refreshSession())) {
    response = await send("GET", path, opts);
  }
  if (!response.ok) {
    const payload = await parseBody(response);
    if (isApiErrorBody(payload)) {
      const { code, message, details } = payload.error;
      throw new ApiError(response.status, code, message, details);
    }
    throw new ApiError(response.status, "HTTP_ERROR", GENERIC_ERROR_MESSAGE);
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? null;
  return { blob: await response.blob(), filename };
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "body">) =>
    request<T>("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, { ...options, body }),
  delete: <T>(path: string, options?: RequestOptions) => request<T>("DELETE", path, options),
};

/** Prefixes a resource path with /api/v1. */
export const v1 = (path: string) => `${appConfig.apiPrefix}${path}`;
