/**
 * Public runtime configuration.
 *
 * NEXT_PUBLIC_* values are inlined at build time. Leave NEXT_PUBLIC_API_URL empty in production
 * so the browser calls the API on the same origin (Nginx routes /api to FastAPI), which keeps
 * HTTP-only auth cookies first-party.
 */
export const appConfig = {
  name: "PaviqBiz",
  company: "PaviqLabs",
  apiBaseUrl: (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, ""),
  apiPrefix: "/api/v1",
} as const;
