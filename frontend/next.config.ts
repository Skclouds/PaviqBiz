import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

// The browser may only call our own origin, plus the API origin when it's separate (local
// Docker: http://localhost:8000). Empty in production: Nginx serves /api on the same origin.
const apiOrigin = (() => {
  try {
    return process.env.NEXT_PUBLIC_API_URL ? new URL(process.env.NEXT_PUBLIC_API_URL).origin : "";
  } catch {
    return "";
  }
})();

// Razorpay Checkout (Phase 19): its script, its payment window (iframe) and the calls it makes.
// Card/UPI details are entered on Razorpay's pages, never ours.
const razorpay = {
  script: "https://checkout.razorpay.com",
  frame: "https://api.razorpay.com https://checkout.razorpay.com",
  connect: "https://api.razorpay.com https://lumberjack.razorpay.com",
};

/**
 * Content-Security-Policy. Next.js inlines small bootstrap scripts and styles, so script/style
 * need 'unsafe-inline' (nonces would force every page to render dynamically). Everything else is
 * locked to our own origin (plus Razorpay Checkout, above): no other third-party scripts, frames,
 * plugins or form targets. The dev server
 * needs eval and websockets for hot reload, so the policy only applies to production builds.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${razorpay.script}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.razorpay.com",
  "font-src 'self' data:",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ""} ${razorpay.connect}`,
  `frame-src ${razorpay.frame}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "worker-src 'self'",
  "manifest-src 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com")',
  },
  ...(isProduction ? [{ key: "Content-Security-Policy", value: csp }] : []),
];

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image (see Dockerfile).
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The service worker (offline notice only) must always be fresh, or an old one lingers.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
