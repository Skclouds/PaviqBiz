"use client";

import { useT, type Key } from "@/lib/i18n";

const ITEMS = ["gst", "money", "paid", "parties", "languages", "messaging"] as const;

export function IndiaSection() {
  const { t } = useT();
  return (
    <section aria-labelledby="india-title" className="border-y bg-muted/40">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
        <div className="space-y-3">
          <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
            {t("landing.india.eyebrow")}
          </p>
          <h2
            id="india-title"
            className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
          >
            {t("landing.india.title")}
          </h2>
          <p className="text-muted-foreground">{t("landing.india.note")}</p>
        </div>
        <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {ITEMS.map((item) => (
            <div key={item} className="border-l-2 border-brand-blue pl-4">
              <dt className="font-semibold text-brand-navy">{t(`landing.india.${item}` as Key)}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {t(`landing.india.${item}Text` as Key)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
