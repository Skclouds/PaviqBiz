"use client";

import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { SupportContact } from "@/features/marketing/components/support-contact";
import { useT, type Key } from "@/lib/i18n";

export function GettingStarted() {
  const { t } = useT();
  return (
    <section aria-labelledby="start-title" className="border-y bg-muted/40">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-xl space-y-3">
            <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
              {t("landing.start.eyebrow")}
            </p>
            <h2
              id="start-title"
              className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
            >
              {t("landing.start.title")}
            </h2>
            <p className="text-muted-foreground">{t("landing.start.intro")}</p>
          </div>
          <Button asChild size="lg">
            <Link href="/signup">
              {t("landing.nav.start")} <ArrowRight />
            </Link>
          </Button>
        </div>
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <li key={n} className="rounded-2xl border bg-card p-5">
              <span className="flex size-9 items-center justify-center rounded-full bg-brand-navy text-sm font-semibold text-white">
                {n}
              </span>
              <h3 className="mt-4 font-semibold text-brand-navy">
                {t(`landing.start.s${n}` as Key)}
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {t(`landing.start.s${n}Text` as Key)}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function BuiltBy() {
  const { t } = useT();
  return (
    <section aria-labelledby="built-title">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-20 sm:px-6 md:grid-cols-[0.8fr_1.2fr]">
        <h2
          id="built-title"
          className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
        >
          {t("landing.built.title")}
        </h2>
        <div className="space-y-4 text-lg leading-relaxed text-muted-foreground">
          <p>{t("landing.built.p1")}</p>
          <p>{t("landing.built.p2")}</p>
          <SupportContact className="text-base" />
        </div>
      </div>
    </section>
  );
}

const FAQ_IDS = [
  "what",
  "who",
  "free",
  "paid",
  "pay",
  "end",
  "gst",
  "part",
  "lang",
  "wa",
  "data",
] as const;

export function Faq() {
  const { t } = useT();
  const items: { q: string; a: ReactNode }[] = [
    ...FAQ_IDS.map((id) => ({
      q: t(`landing.faq.${id}Q` as Key),
      a: t(`landing.faq.${id}A` as Key) as ReactNode,
    })),
    { q: t("landing.faq.contactQ"), a: <SupportContact /> },
  ];
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20 border-t">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
        <div className="space-y-3">
          <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
            {t("landing.faq.eyebrow")}
          </p>
          <h2
            id="faq-title"
            className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
          >
            {t("landing.faq.title")}
          </h2>
        </div>
        <div className="divide-y rounded-3xl border bg-card">
          {items.map((item) => (
            <details key={item.q} className="group px-5 py-1 sm:px-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium text-brand-navy focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                {item.q}
                <ChevronDown
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden
                />
              </summary>
              <div className="pb-5 text-sm leading-relaxed text-muted-foreground">{item.a}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCta() {
  const { t } = useT();
  return (
    <section aria-labelledby="cta-title" className="px-4 pb-20 sm:px-6">
      <div className="mx-auto max-w-6xl rounded-3xl bg-brand-navy px-6 py-14 text-center text-white sm:px-12">
        <h2 id="cta-title" className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          {t("landing.cta.title")}
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-lg text-white/75">{t("landing.cta.body")}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button
            asChild
            size="lg"
            className="h-12 bg-white px-6 text-base text-brand-navy hover:bg-white/90"
          >
            <Link href="/signup">
              {t("landing.cta.start")} <ArrowRight />
            </Link>
          </Button>
          <Button
            asChild
            size="lg"
            variant="outline"
            className="h-12 border-white/40 bg-transparent px-6 text-base text-white hover:bg-white/10 hover:text-white"
          >
            <Link href="#how-it-works">{t("landing.cta.how")}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

/** A short pointer to /download. Says "on the way" until a real Android link is configured. */
export function GetTheApp({ androidAvailable }: { androidAvailable: boolean }) {
  const { t } = useT();
  return (
    <section aria-labelledby="get-app-title" className="border-t">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl space-y-2">
          <h2 id="get-app-title" className="text-2xl font-bold tracking-tight text-brand-navy">
            {t("landing.download.sectionTitle")}
          </h2>
          <p className="text-muted-foreground">
            {androidAvailable
              ? t("landing.download.sectionTextAndroid")
              : t("landing.download.sectionText")}
          </p>
        </div>
        <Button asChild variant="outline" size="lg">
          <Link href="/download">
            {t("landing.download.sectionCta")} <ArrowRight />
          </Link>
        </Button>
      </div>
    </section>
  );
}
