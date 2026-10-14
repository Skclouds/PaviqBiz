/**
 * Public build-time configuration. EXPO_PUBLIC_* values are inlined into the app bundle, so only
 * non-secret values belong here (never API keys, Razorpay, WhatsApp or Anthropic credentials).
 */

const DEV_DEFAULT = "http://10.0.2.2:8000"; // the Android emulator's address for this computer

function resolveApiUrl(raw: string | undefined, isDev: boolean): string {
  const value = (raw ?? "").trim().replace(/\/+$/, "") || (isDev ? DEV_DEFAULT : "");
  if (!value) {
    throw new Error("EXPO_PUBLIC_API_URL is not set for this build.");
  }
  if (!isDev && !value.startsWith("https://")) {
    // Release builds talk to the API over HTTPS only.
    throw new Error("EXPO_PUBLIC_API_URL must use https:// in release builds.");
  }
  return value;
}

export const config = {
  apiUrl: resolveApiUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__),
  apiPrefix: "/api/v1",
  /** The web app, for things not yet in the Android app (same origin as the API in production). */
  webUrl: (process.env.EXPO_PUBLIC_WEB_URL ?? "").trim().replace(/\/+$/, ""),
  requestTimeoutMs: 20_000,
};

export const __test__ = { resolveApiUrl };
