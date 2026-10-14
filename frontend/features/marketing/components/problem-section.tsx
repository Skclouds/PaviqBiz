"use client";

import { ArrowRight, Boxes, CalendarCheck, HandCoins, ListChecks } from "lucide-react";

import { ExampleFrame } from "@/features/marketing/components/example-frame";
import { useT, type Key } from "@/lib/i18n";

const QUESTIONS = [1, 2, 3, 4, 5] as const;

const ATTENTION = [
  { icon: HandCoins, key: "promise", tone: "bg-warning/15 text-warning-foreground" },
  { icon: CalendarCheck, key: "overdue", tone: "bg-destructive/10 text-destructive" },
  { icon: Boxes, key: "stock", tone: "bg-brand-tint text-brand-blue" },
  { icon: ListChecks, key: "task", tone: "bg-muted text-foreground" },
] as const;

/** Illustrative "morning" view: what PaviqBiz surfaces, each item tagged with its real source. */
function MorningCard() {
  const { t } = useT();
  return (
    <ExampleFrame title={t("landing.morning.title")}>
      <p className="text-sm font-semibold text-brand-navy">{t("landing.morning.heading")}</p>
      <ul className="mt-3 space-y-2.5">
        {ATTENTION.map(({ icon: Icon, key, tone }) => (
          <li key={key} className="flex gap-3 rounded-xl border p-3">
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">
                {t(`landing.morning.${key}` as Key)}
              </span>
              <span className="block text-xs text-muted-foreground">
                {t(`landing.morning.${key}Detail` as Key)}
              </span>
              <span className="mt-1 block text-[11px] font-medium text-brand-blue">
                {t(`landing.morning.${key}Source` as Key)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {(
          [
            ["landing.morning.sales", "₹48,250"],
            ["landing.morning.received", "₹31,900"],
            ["landing.morning.due", "₹1,32,600"],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-lg bg-muted/70 px-2 py-2.5">
            <p className="text-[11px] text-muted-foreground">{t(label)}</p>
            <p className="text-sm font-semibold text-brand-navy tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <figcaption className="sr-only">{t("landing.morning.caption")}</figcaption>
    </ExampleFrame>
  );
}

export function ProblemSection() {
  const { t } = useT();
  return (
    <section id="product" aria-labelledby="problem-title" className="scroll-mt-20">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.95fr_1.05fr] lg:gap-16">
        <div className="space-y-6">
          <div className="space-y-4">
            <h2
              id="problem-title"
              className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
            >
              {t("landing.problem.title")}
            </h2>
            <p className="text-lg leading-relaxed text-muted-foreground">
              {t("landing.problem.p1")}
            </p>
            <p className="text-lg leading-relaxed text-muted-foreground">
              {t("landing.problem.p2")}
            </p>
          </div>
          <MorningCard />
        </div>
        <ol className="space-y-3 self-center" aria-label={t("landing.problem.listLabel")}>
          {QUESTIONS.map((n) => (
            <li
              key={n}
              className="grid items-center gap-2 rounded-2xl border bg-card p-4 sm:grid-cols-[1fr_auto_1.2fr] sm:gap-4"
            >
              <p className="flex items-baseline gap-3 font-semibold text-brand-navy">
                <span className="text-sm font-medium text-brand-blue tabular-nums" aria-hidden>
                  {String(n).padStart(2, "0")}
                </span>
                {t(`landing.problem.q${n}` as Key)}
              </p>
              <ArrowRight className="hidden size-4 text-muted-foreground sm:block" aria-hidden />
              <p className="text-sm text-muted-foreground sm:text-base">
                {t(`landing.problem.a${n}` as Key)}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
