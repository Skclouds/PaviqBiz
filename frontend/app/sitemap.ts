import type { MetadataRoute } from "next";

import { appConfig } from "@/lib/config";

/** Public pages only. Empty until NEXT_PUBLIC_SITE_URL is set (a sitemap needs absolute URLs). */
export default function sitemap(): MetadataRoute.Sitemap {
  if (!appConfig.siteUrl) return [];
  return [
    { url: `${appConfig.siteUrl}/`, changeFrequency: "monthly", priority: 1 },
    { url: `${appConfig.siteUrl}/download`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${appConfig.siteUrl}/signup`, changeFrequency: "yearly", priority: 0.6 },
    { url: `${appConfig.siteUrl}/login`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
