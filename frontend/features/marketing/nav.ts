import type { Key } from "@/lib/i18n";

/** Sections of the landing page (anchors on "/", so they also work from other public pages). */
export const MARKETING_NAV: { href: string; labelKey: Key }[] = [
  { href: "/#product", labelKey: "landing.nav.product" },
  { href: "/#why", labelKey: "landing.nav.why" },
  { href: "/#pricing", labelKey: "landing.nav.pricing" },
  { href: "/#trust", labelKey: "landing.nav.trust" },
  { href: "/#faq", labelKey: "landing.nav.faq" },
];
