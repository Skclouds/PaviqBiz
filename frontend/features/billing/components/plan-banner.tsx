"use client";

import { CalendarClock, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/session-provider";
import { daysUntil } from "@/features/billing/plan-info";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatDate } from "@/utils/format";

/**
 * For owners: a trial or paid period ending soon (or ended, during grace). Nothing for staff,
 * who can't act on it, and nothing once the next period is already paid.
 */
export function PlanBanner() {
  const { organization, can } = useSession();
  const { t } = useT();
  const sub = organization.subscription;
  if (!sub || !can("billing:manage")) return null;

  let title: string | null = null;
  let body = "";
  let action = t("plan.renew");
  let urgent = false;
  if (sub.status === "TRIALING") {
    const left = daysUntil(sub.trial_ends_at);
    if (left !== null && left <= 5) {
      title = t("plan.trialEnds", { plan: sub.plan_name, date: formatDate(sub.trial_ends_at) });
      body = t("plan.trialEndsBody");
      action = t("plan.choose");
    }
  } else if (sub.status === "PAST_DUE") {
    title = t("plan.pastDue", { plan: sub.plan_name });
    body = t("plan.pastDueBody", { date: formatDate(sub.grace_ends_at) });
    urgent = true;
  } else if (sub.current_period_end && !sub.renewal_paid) {
    const left = daysUntil(sub.current_period_end);
    if (left !== null && left <= 7) {
      title = t("plan.periodEnds", {
        plan: sub.plan_name,
        date: formatDate(sub.current_period_end),
      });
      body = t("plan.periodEndsBody");
    }
  }
  if (!title) return null;

  const Icon = urgent ? TriangleAlert : CalendarClock;
  return (
    <div
      role="status"
      className={cn(
        "mb-6 flex flex-col gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center print:hidden",
        urgent ? "border-warning/50 bg-warning/10" : "border-brand-blue/30 bg-brand-tint",
      )}
    >
      <Icon
        className={cn("size-5 shrink-0", urgent ? "text-warning-foreground" : "text-brand-blue")}
        aria-hidden
      />
      <p className="flex-1">
        <span className="font-medium">{title}</span> {body}
      </p>
      <Button size="sm" variant={urgent ? "default" : "outline"} asChild>
        <Link href="/settings?tab=billing">{action}</Link>
      </Button>
    </div>
  );
}
