"use client";

import type { ReactNode } from "react";

import { useLocale } from "@/lib/i18n";

/** <main> with the page language, so screen readers and fonts follow the chosen language. */
export function LandingMain({ children }: { children: ReactNode }) {
  const locale = useLocale();
  return (
    <main className="flex-1" lang={locale === "en" ? "en-IN" : locale}>
      {children}
    </main>
  );
}
