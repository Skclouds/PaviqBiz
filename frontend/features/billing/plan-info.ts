/** Wording for plans, limits and subscription states (Phase 19), shared by billing screens. */
import type {
  BillingCycle,
  Plan,
  PlanFeature,
  Quote,
  SessionSubscription,
  Subscription,
} from "@/types/billing";
import { formatDate, formatINR } from "@/utils/format";

export const FEATURE_LABEL: Record<PlanFeature, string> = {
  PURCHASES: "Suppliers and purchase bills",
  MESSAGING: "WhatsApp and email messages to customers",
  AI_ASSISTANT: "AI business assistant",
};

export const ALL_FEATURES = Object.keys(FEATURE_LABEL) as PlanFeature[];

export const CYCLE_LABEL: Record<BillingCycle, string> = { MONTHLY: "monthly", YEARLY: "yearly" };

export function rupees(value: string): string {
  return formatINR(Number(value));
}

export function limitText(value: number | null, noun: string): string {
  return value === null ? `Unlimited ${noun}` : `${value.toLocaleString("en-IN")} ${noun}`;
}

/** "2 months free" when yearly costs less than 12 monthly payments. */
export function yearlySaving(plan: Plan): string | null {
  const saving = Number(plan.price_monthly) * 12 - Number(plan.price_yearly);
  if (saving <= 0 || plan.is_free) return null;
  const months = Math.floor(saving / Number(plan.price_monthly));
  return months >= 1 ? `${months} month${months > 1 ? "s" : ""} free` : `Save ${formatINR(saving)}`;
}

export function daysUntil(iso: string | null, now = new Date()): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000);
}

/** One plain sentence describing where the business stands. */
export function statusSentence(sub: Subscription | SessionSubscription, planName: string): string {
  const paidPlan = "current_period_end" in sub && sub.current_period_end;
  switch (sub.status) {
    case "TRIALING": {
      const left = daysUntil(sub.trial_ends_at);
      const when = formatDate(sub.trial_ends_at);
      return left !== null && left <= 1
        ? `Your free trial of ${planName} ends on ${when}.`
        : `Free trial of ${planName} until ${when} (${left} days left).`;
    }
    case "PAST_DUE":
      return `Your ${planName} plan ended on ${formatDate(sub.current_period_end)}. Its features stay on until ${formatDate(sub.grace_ends_at)}; after that you'll move to the free Starter plan.`;
    default:
      return paidPlan
        ? `Paid until ${formatDate(sub.current_period_end)}. Nothing is charged automatically.`
        : `${planName} is free. Upgrade any time for more team members, sales and features.`;
  }
}

/** The button text and the line under it for one plan card. */
export function quoteAction(
  quote: Quote,
  plan: Plan,
  currentCode: string,
  status: Subscription["status"],
): { label: string; note: string | null } {
  if (quote.blocked_reason) return { label: "Not available now", note: quote.blocked_reason };
  const isCurrent = plan.code === currentCode && status !== "TRIALING";
  if (quote.starts === "after") {
    return {
      label: isCurrent ? `Renew for ${rupees(quote.amount)}` : `Switch for ${rupees(quote.amount)}`,
      note: `Starts on ${formatDate(quote.starts_on)}, when your current period ends.`,
    };
  }
  const credit = Number(quote.credit);
  if (credit > 0) {
    return {
      label: `Upgrade for ${rupees(quote.amount)}`,
      note: `Starts today. ${rupees(quote.credit)} credit for the unused days of your current plan.`,
    };
  }
  return {
    label: isCurrent ? `Renew for ${rupees(quote.amount)}` : `Choose ${plan.name}`,
    note:
      status === "TRIALING" && plan.code === currentCode ? "Keeps what you're trying now." : null,
  };
}
