"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { BillingShowcase } from "@/features/marketing/components/billing-showcase";
import { useT, type Key } from "@/lib/i18n";

const WHO: Key[] = [
  "landing.hero.who.retail",
  "landing.hero.who.wholesale",
  "landing.hero.who.services",
  "landing.hero.who.teams",
];

export function Hero() {
  const { t } = useT();
  return (
    <section
      aria-labelledby="hero-title"
      className="border-b bg-gradient-to-b from-brand-tint/70 to-background"
    >
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-12 pb-16 sm:px-6 md:pt-16 lg:grid-cols-[1.05fr_1fr] lg:pb-20">
        <div className="space-y-6">
          <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
            {t("landing.hero.eyebrow")}
          </p>
          <h1
            id="hero-title"
            className="text-4xl leading-[1.15] font-bold tracking-tight text-balance text-brand-navy sm:text-5xl"
          >
            {t("landing.hero.title")}
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
            {t("landing.hero.body")}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="h-12 px-6 text-base">
              <Link href="/signup">
                {t("landing.hero.start")} <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
              <Link href="#how-it-works">{t("landing.hero.explore")}</Link>
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{t("landing.hero.free")}</p>
          <ul
            aria-label={t("landing.hero.madeFor")}
            className="flex flex-wrap gap-2 pt-2 text-xs font-medium text-brand-navy"
          >
            {WHO.map((key) => (
              <li key={key} className="rounded-full border bg-card px-3 py-1">
                {t(key)}
              </li>
            ))}
          </ul>
        </div>
        <BillingShowcase />
      </div>
    </section>
  );
}
