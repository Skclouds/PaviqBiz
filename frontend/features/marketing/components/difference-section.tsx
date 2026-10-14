"use client";

import { CalendarClock, HeartHandshake, ShieldCheck, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { AssistantNote } from "@/features/marketing/components/assistant-note";
import { useT, type Key } from "@/lib/i18n";

const DIFFERENCES: { id: string; icon: LucideIcon; how: number; assistant?: boolean }[] = [
  { id: "today", icon: CalendarClock, how: 3 },
  { id: "customers", icon: HeartHandshake, how: 3 },
  { id: "numbers", icon: ShieldCheck, how: 4 },
  { id: "simple", icon: Sparkles, how: 3, assistant: true },
];

export function DifferenceSection() {
  const { t } = useT();
  const k = (id: string, field: string) => t(`landing.why.${id}.${field}` as Key);
  return (
    <section id="why" aria-labelledby="why-title" className="scroll-mt-20 border-y bg-muted/40">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="max-w-2xl space-y-3">
          <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
            {t("landing.why.eyebrow")}
          </p>
          <h2
            id="why-title"
            className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
          >
            {t("landing.why.title")}
          </h2>
        </div>
        <div className="mt-12 divide-y rounded-3xl border bg-card">
          {DIFFERENCES.map((d) => (
            <article
              key={d.id}
              className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[0.8fr_1.4fr_0.8fr] lg:gap-10"
            >
              <div className="space-y-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-brand-navy text-white">
                  <d.icon className="size-5" aria-hidden />
                </span>
                <h3 className="text-xl font-semibold text-brand-navy">{k(d.id, "title")}</h3>
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">
                    {t("landing.why.problemLabel")}{" "}
                  </span>
                  {k(d.id, "problem")}
                </p>
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t("landing.why.howLabel")}
                </p>
                <ul className="space-y-2">
                  {Array.from({ length: d.how }, (_, i) => (
                    <li key={i} className="flex gap-2.5 text-sm leading-relaxed">
                      <span
                        className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-blue"
                        aria-hidden
                      />
                      {k(d.id, `how${i + 1}`)}
                    </li>
                  ))}
                </ul>
                {d.assistant ? <AssistantNote /> : null}
              </div>
              <div className="rounded-2xl bg-brand-tint p-4 lg:self-start">
                <p className="mb-1 text-xs font-semibold tracking-wide text-brand-blue uppercase">
                  {t("landing.why.forYou")}
                </p>
                <p className="font-medium text-brand-navy">{k(d.id, "outcome")}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
