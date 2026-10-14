import type { MetadataRoute } from "next";

import { appConfig } from "@/lib/config";

/** The landing page is public; the app itself (behind sign-in) is not for search engines. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/dashboard",
        "/settings",
        "/onboarding",
        "/customers",
        "/sales",
        "/products",
        "/payments",
        "/expenses",
        "/tasks",
        "/inventory",
        "/reports",
        "/suppliers",
        "/purchases",
        "/collections",
        "/messages",
        "/assistant",
        "/admin",
        "/invite",
        "/verify-email",
        "/reset-password",
        "/forgot-password",
      ],
    },
    ...(appConfig.siteUrl ? { sitemap: `${appConfig.siteUrl}/sitemap.xml` } : {}),
  };
}
