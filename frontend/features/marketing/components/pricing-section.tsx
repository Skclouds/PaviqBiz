"use client";

import { Check, Minus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ErrorState } from "@/components/common/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ALL_FEATURES } from "@/features/billing/plan-info";
import { useApiResource } from "@/hooks/use-api-resource";
import { useT, type Key, type TFunction } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { publicService } from "@/services/public-service";
import type { PlanFeature } from "@/types/billing";
import type { PublicPlan, PublicPricing } from "@/types/public";
import { formatINR } from "@/utils/format";

/*
 * Every plan, price, limit and feature here comes from GET /public/pricing, which reads the same
 * plans table that billing enforces. Nothing commercial is hardcoded. Until PaviqLabs publishes
 * prices (PUBLISH_PRICING), only plan names and included features are shown.
 */

function description(t: TFunction, plan: PublicPlan): string {
  const key = `landing.pricing.descriptions.${plan.code}` as Key;
  const translated = t(key);
  return translated === key ? plan.description : translated;
}

function featureLabel(t: TFunction, feature: PlanFeature): string {
  return t(`landing.pricing.features.${feature}` as Key);
}

function Yes({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={cn("inline-flex items-start gap-1.5", !on && "text-muted-foreground")}>
      {on ? (
        <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
      ) : (
        <Minus className="mt-0.5 size-4 shrink-0" aria-hidden />
      )}
      <span>{label}</span>
    </span>
  );
}

function priceBlock(t: TFunction, plan: PublicPlan, published: boolean): ReactNode {
  if (plan.is_free) {
    return <span className="text-3xl font-bold text-brand-navy">{t("landing.pricing.free")}</span>;
  }
  if (!published || plan.price_monthly === null || plan.price_yearly === null) {
    return (
      <span className="text-base font-semibold text-muted-foreground">
        {t("landing.pricing.priceSoon")}
      </span>
    );
  }
  const monthly = Number(plan.price_monthly);
  const yearly = Number(plan.price_yearly);
  const saving = monthly * 12 - yearly;
  const months = Math.floor(saving / monthly);
  const savingText =
    saving > 0
      ? months >= 1
        ? t("landing.pricing.monthsFree", { count: months })
        : t("landing.pricing.save", { amount: formatINR(saving) })
      : null;
  return (
    <span className="block space-y-1">
      <span className="block">
        <span className="text-3xl font-bold text-brand-navy tabular-nums">
          {formatINR(monthly)}
        </span>
        <span className="text-sm text-muted-foreground"> {t("landing.pricing.aMonth")}</span>
      </span>
      <span className="block text-sm text-muted-foreground">
        {t("landing.pricing.orYear", { amount: formatINR(yearly) })}
        {savingText ? ` (${savingText})` : ""}
      </span>
    </span>
  );
}

function limitRows(t: TFunction, plan: PublicPlan, published: boolean): [string, ReactNode][] {
  if (!published) return [];
  const members =
    plan.max_members === null
      ? t("landing.pricing.noLimitPeople")
      : t("landing.pricing.people", { count: plan.max_members.toLocaleString("en-IN") });
  const sales =
    plan.max_sales_per_month === null
      ? t("landing.pricing.noLimitSales")
      : t("landing.pricing.salesMonth", {
          count: plan.max_sales_per_month.toLocaleString("en-IN"),
        });
  const questions = plan.features.includes("AI_ASSISTANT") ? (
    plan.max_ai_questions_per_month === null ? (
      t("landing.pricing.noLimitQuestions")
    ) : (
      t("landing.pricing.questionsMonth", {
        count: plan.max_ai_questions_per_month.toLocaleString("en-IN"),
      })
    )
  ) : (
    <Yes on={false} label={t("landing.pricing.notIncluded")} />
  );
  return [
    [t("landing.pricing.team"), members],
    [t("landing.pricing.sales"), sales],
    [t("landing.pricing.questions"), questions],
  ];
}

function PlanAction({ plan, data }: { plan: PublicPlan; data: PublicPricing }) {
  const { t } = useT();
  return (
    <div className="space-y-2">
      <Button asChild className="w-full" variant={plan.is_free ? "default" : "outline"}>
        <Link href="/signup">
          {plan.is_free
            ? t("landing.pricing.startFree")
            : t("landing.pricing.startThen", { plan: plan.name })}
        </Link>
      </Button>
      {!plan.is_free && data.published ? (
        <p className="text-xs text-muted-foreground">
          {data.trial_plan_name === plan.name && data.trial_days
            ? `${t("landing.pricing.trialNote", { days: data.trial_days, plan: plan.name })} `
            : ""}
          {t("landing.pricing.payAnyTime")}
        </p>
      ) : null}
    </div>
  );
}

/** One card per plan: used on phones/tablets, and everywhere while prices aren't published. */
function PlanCards({ data, className }: { data: PublicPricing; className?: string }) {
  const { t } = useT();
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {data.plans.map((plan) => (
        <article key={plan.code} className="flex flex-col gap-4 rounded-3xl border bg-card p-5">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold text-brand-navy">{plan.name}</h3>
            <p className="text-sm text-muted-foreground">{description(t, plan)}</p>
          </div>
          {priceBlock(t, plan, data.published)}
          <ul className="flex-1 space-y-2 border-t pt-3 text-sm">
            <li>
              <Yes on label={t("landing.pricing.everyday")} />
            </li>
            {ALL_FEATURES.map((f) => (
              <li key={f}>
                <Yes on={plan.features.includes(f)} label={featureLabel(t, f)} />
              </li>
            ))}
          </ul>
          {data.published ? (
            <dl className="space-y-2 text-sm">
              {limitRows(t, plan, true).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 border-t pt-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right">{value}</dd>
                </div>
              ))}
            </dl>
          ) : !plan.is_free ? (
            <p className="text-xs text-muted-foreground">{t("landing.pricing.limitsSoon")}</p>
          ) : null}
          <PlanAction plan={plan} data={data} />
        </article>
      ))}
    </div>
  );
}

function Comparison({ data }: { data: PublicPricing }) {
  const { t } = useT();
  const plans = data.plans;
  const rows: { label: string; cell: (p: PublicPlan) => ReactNode }[] = [
    { label: t("landing.pricing.whoFor"), cell: (p) => description(t, p) },
    { label: t("landing.pricing.price"), cell: (p) => priceBlock(t, p, true) },
    ...[0, 1, 2].map((i) => ({
      label: limitRows(t, plans[0], true)[i][0],
      cell: (p: PublicPlan) => limitRows(t, p, true)[i][1],
    })),
    {
      label: t("landing.pricing.everyday"),
      cell: () => <Yes on label={t("landing.pricing.included")} />,
    },
    ...ALL_FEATURES.map((f) => ({
      label: featureLabel(t, f),
      cell: (p: PublicPlan) => (
        <Yes
          on={p.features.includes(f)}
          label={
            p.features.includes(f)
              ? t("landing.pricing.included")
              : t("landing.pricing.notIncluded")
          }
        />
      ),
    })),
  ];
  return (
    <div className="hidden overflow-x-auto rounded-3xl border bg-card lg:block">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{t("landing.pricing.table")}</caption>
        <thead>
          <tr className="border-b">
            <th scope="col" className="w-48 p-5 align-bottom font-medium text-muted-foreground">
              {t("landing.pricing.plan")}
            </th>
            {plans.map((p) => (
              <th
                key={p.code}
                scope="col"
                className="p-5 align-bottom text-lg font-semibold text-brand-navy"
              >
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b align-top last:border-0">
              <th scope="row" className="p-5 font-medium text-muted-foreground">
                {row.label}
              </th>
              {plans.map((p) => (
                <td key={p.code} className="p-5">
                  {row.cell(p)}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td className="p-5" />
            {plans.map((p) => (
              <td key={p.code} className="p-5">
                <PlanAction plan={p} data={data} />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function PolicyList({ data }: { data: PublicPricing | undefined }) {
  const { t } = useT();
  const items = [
    t("landing.pricing.prepaid"),
    t("landing.pricing.noAuto"),
    t("landing.pricing.upfront"),
    t("landing.pricing.upgrade"),
    data?.grace_days
      ? t("landing.pricing.endsGrace", { days: data.grace_days })
      : t("landing.pricing.endsShort"),
    data?.online_payment === "razorpay"
      ? t("landing.pricing.payRazorpay")
      : data?.online_payment === "test"
        ? t("landing.pricing.payTest")
        : t("landing.pricing.paySoon"),
    data?.gst_invoices ? t("landing.pricing.gstInvoice") : t("landing.pricing.receipt"),
  ];
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5 text-sm leading-relaxed">
          <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          {item}
        </li>
      ))}
    </ul>
  );
}

export function PricingSection() {
  const { t } = useT();
  const pricing = useApiResource(publicService.pricing);
  const data = pricing.data;

  return (
    <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20">
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-20 sm:px-6">
        <div className="max-w-2xl space-y-3">
          <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
            {t("landing.pricing.eyebrow")}
          </p>
          <h2
            id="pricing-title"
            className="text-3xl font-bold tracking-tight text-balance text-brand-navy sm:text-4xl"
          >
            {t("landing.pricing.title")}
          </h2>
          <p className="text-lg text-muted-foreground">{t("landing.pricing.intro")}</p>
        </div>

        {pricing.error ? (
          <ErrorState message={t("landing.pricing.error")} onRetry={pricing.reload} />
        ) : !data ? (
          <Skeleton className="h-96 rounded-3xl" aria-label={t("landing.pricing.loading")} />
        ) : data.published ? (
          <>
            <Comparison data={data} />
            <PlanCards data={data} className="lg:hidden" />
          </>
        ) : (
          <div className="space-y-4">
            <PlanCards data={data} />
            <p className="text-sm text-muted-foreground">{t("landing.pricing.previewNote")}</p>
          </div>
        )}

        <div className="rounded-3xl bg-muted/50 p-6 sm:p-8">
          <h3 className="mb-4 font-semibold text-brand-navy">{t("landing.pricing.howTitle")}</h3>
          <PolicyList data={data} />
          <p className="mt-4 text-sm text-muted-foreground">{t("landing.pricing.messagingNote")}</p>
        </div>
      </div>
    </section>
  );
}
