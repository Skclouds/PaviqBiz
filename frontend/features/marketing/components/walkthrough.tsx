"use client";

import { Boxes, FileText, HandCoins, IndianRupee, MessageCircle, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { ExampleFrame } from "@/features/marketing/components/example-frame";
import { useT, type Key, type TFunction } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/*
 * One example customer followed through the product. The figures add up:
 * 2 × ₹1,850 + 1 × ₹2,150 = ₹5,850; 5% GST = ₹292.50; total ₹6,142.50;
 * ₹4,000 paid by UPI leaves ₹2,142.50 due. Names and amounts are illustrative.
 */

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex justify-between gap-4 py-1.5 text-sm",
        strong && "font-semibold text-brand-navy",
      )}
    >
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Pill({ children, tone }: { children: ReactNode; tone: "ok" | "warn" | "info" }) {
  const styles = {
    ok: "bg-success/15 text-success",
    warn: "bg-warning/20 text-warning-foreground",
    info: "bg-brand-tint text-brand-blue",
  };
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", styles[tone])}>
      {children}
    </span>
  );
}

function Tiles({ items }: { items: [string, string][] }) {
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      {items.map(([l, v]) => (
        <div key={l} className="rounded-lg bg-muted/70 p-2">
          <p className="text-[11px] text-muted-foreground">{l}</p>
          <p className="font-semibold tabular-nums">{v}</p>
        </div>
      ))}
    </div>
  );
}

type StepId = "sale" | "payment" | "due" | "customer" | "reminder" | "today";

const STEPS: { id: StepId; icon: LucideIcon }[] = [
  { id: "sale", icon: FileText },
  { id: "payment", icon: IndianRupee },
  { id: "due", icon: HandCoins },
  { id: "customer", icon: UserRound },
  { id: "reminder", icon: MessageCircle },
  { id: "today", icon: Boxes },
];

function StepBody({ id, t }: { id: StepId; t: TFunction }) {
  const w = (field: string) => t(`landing.walk.${id}.${field}` as Key);
  switch (id) {
    case "sale":
      return (
        <div>
          <p className="mb-2 text-sm text-muted-foreground">{w("customer")}</p>
          <div className="divide-y rounded-lg border px-3">
            <Row label={w("rice")} value="₹3,700.00" />
            <Row label={w("sugar")} value="₹2,150.00" />
          </div>
          <div className="mt-3 px-3">
            <Row label={w("taxable")} value="₹5,850.00" />
            <Row label={w("tax")} value="₹292.50" />
            <Row label={w("total")} value="₹6,142.50" strong />
          </div>
        </div>
      );
    case "payment":
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">{w("amount")}</p>
              <p className="font-semibold tabular-nums">₹4,000.00</p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">{w("method")}</p>
              <p className="font-semibold">{w("upi")}</p>
            </div>
          </div>
          <p className="flex items-center justify-between rounded-lg bg-success/10 px-3 py-2 text-sm">
            {w("recorded")} <Pill tone="ok">{w("saved")}</Pill>
          </p>
        </div>
      );
    case "due":
      return (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">{w("status")}</span>
            <Pill tone="warn">{w("part")}</Pill>
          </div>
          <Row label={w("total")} value="₹6,142.50" />
          <Row label={w("paid")} value="₹4,000.00" />
          <Row label={w("still")} value="₹2,142.50" strong />
          <p className="mt-2 text-xs text-muted-foreground">{w("dueDate")}</p>
        </div>
      );
    case "customer":
      return (
        <div className="space-y-3 text-sm">
          <Tiles
            items={[
              [w("billed"), "₹84,300"],
              [w("received"), "₹82,157.50"],
              [w("balance"), "₹2,142.50"],
            ]}
          />
          <div className="rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{w("promise")}</span>
              <Pill tone="info">{w("promiseDue")}</Pill>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{w("note")}</p>
          </div>
        </div>
      );
    case "reminder":
      return (
        <div className="space-y-3">
          <div className="rounded-2xl rounded-tl-sm bg-success/10 p-3 text-sm leading-relaxed">
            {w("message")}
          </div>
          <p className="flex flex-wrap gap-2 text-xs">
            <Pill tone="ok">{w("consent")}</Pill>
            <Pill tone="info">{w("sent")}</Pill>
          </p>
        </div>
      );
    case "today":
      return (
        <div className="space-y-3 text-sm">
          <Tiles
            items={[
              [w("sales"), "₹48,250"],
              [w("received"), "₹31,900"],
              [w("expenses"), "₹6,400"],
            ]}
          />
          <div className="flex items-center justify-between rounded-lg border p-3">
            <span>{w("item")}</span>
            <span className="flex items-center gap-2">
              <span className="tabular-nums">{w("bags")}</span>
              <Pill tone="warn">{w("low")}</Pill>
            </span>
          </div>
        </div>
      );
  }
}

/** Six steps of a real workflow; each tab swaps the example screen. Arrow keys move between tabs. */
export function Walkthrough() {
  const { t } = useT();
  const [active, setActive] = useState(0);
  const step = STEPS[active];

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const keys: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    let next: number | null = null;
    if (event.key in keys) next = (active + keys[event.key] + STEPS.length) % STEPS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = STEPS.length - 1;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    document.getElementById(`walk-tab-${STEPS[next].id}`)?.focus();
  };

  return (
    <section id="how-it-works" aria-labelledby="walk-title" className="scroll-mt-20">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="max-w-2xl space-y-3">
          <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
            {t("landing.walk.eyebrow")}
          </p>
          <h2
            id="walk-title"
            className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
          >
            {t("landing.walk.title")}
          </h2>
          <p className="text-lg text-muted-foreground">{t("landing.walk.intro")}</p>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
          <div
            role="tablist"
            aria-label={t("landing.walk.tabs")}
            aria-orientation="vertical"
            className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0"
          >
            {STEPS.map((s, index) => {
              const selected = index === active;
              return (
                <button
                  key={s.id}
                  id={`walk-tab-${s.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`walk-panel-${s.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActive(index)}
                  onKeyDown={onKeyDown}
                  className={cn(
                    "flex shrink-0 items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:shrink",
                    selected
                      ? "border-brand-navy bg-brand-navy text-white"
                      : "bg-card hover:bg-muted",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold",
                      selected ? "bg-white/15" : "bg-brand-tint text-brand-blue",
                    )}
                    aria-hidden
                  >
                    {index + 1}
                  </span>
                  <span className="text-sm font-medium whitespace-nowrap lg:whitespace-normal">
                    {t(`landing.walk.${s.id}.label` as Key)}
                  </span>
                  <s.icon className="ml-auto hidden size-4 opacity-70 lg:block" aria-hidden />
                </button>
              );
            })}
          </div>

          <div
            id={`walk-panel-${step.id}`}
            role="tabpanel"
            aria-labelledby={`walk-tab-${step.id}`}
            className="space-y-5"
          >
            <div className="space-y-2">
              <h3 className="text-xl font-semibold text-brand-navy">
                {t(`landing.walk.${step.id}.title` as Key)}
              </h3>
              <p className="leading-relaxed text-muted-foreground">
                {t(`landing.walk.${step.id}.text` as Key)}
              </p>
            </div>
            <ExampleFrame title={t(`landing.walk.${step.id}.screen` as Key)}>
              <StepBody id={step.id} t={t} />
            </ExampleFrame>
          </div>
        </div>
      </div>
    </section>
  );
}
