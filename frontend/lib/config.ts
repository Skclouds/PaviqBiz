/**
 * Public runtime configuration.
 *
 * NEXT_PUBLIC_* values are inlined at build time. Leave NEXT_PUBLIC_API_URL empty in production
 * so the browser calls the API on the same origin (Nginx routes /api to FastAPI), which keeps
 * HTTP-only auth cookies first-party.
 */
/**
 * A public HTTPS address, or "" when unset, not HTTPS or pointing at this machine/LAN. Download
 * links and QR codes must never lead to a placeholder, localhost or plain-HTTP address.
 */
export function publicHttpsUrl(value: string | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const host = url.hostname;
    const local =
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host === "[::1]" ||
      /^(127|10)\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    return url.protocol === "https:" && !local ? url.toString().replace(/\/+$/, "") : "";
  } catch {
    return "";
  }
}

export const appConfig = {
  name: "PaviqBiz",
  company: "PaviqLabs",
  apiBaseUrl: (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, ""),
  apiPrefix: "/api/v1",
  /** Public address of the website, e.g. "https://paviqbiz.com" (NEXT_PUBLIC_SITE_URL). Used for
   * the canonical URL, sitemap and social previews; empty = not configured, so they're omitted. */
  /** PaviqLabs' public contact details (shown on the website). */
  contact: {
    phone: "+91-9405980596",
    phoneHref: "tel:+919405980596",
    linkedin: "https://www.linkedin.com/company/paviqlabs/",
  },
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/+$/, ""),
  /**
   * The Android app (Mobile M1). NEXT_PUBLIC_ANDROID_APP_URL is the real Google Play listing, or
   * (with NEXT_PUBLIC_ANDROID_APP_CHANNEL=beta) a real test-build link for invited testers.
   * Empty = not published yet: the website says "coming soon" and points to the web app.
   */
  androidApp: {
    url: publicHttpsUrl(process.env.NEXT_PUBLIC_ANDROID_APP_URL),
    channel: process.env.NEXT_PUBLIC_ANDROID_APP_CHANNEL === "beta" ? "beta" : "play",
  },
} as const;
