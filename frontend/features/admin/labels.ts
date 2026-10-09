import type { SubscriptionStatus } from "@/types/billing";

export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  TRIALING: "Trial",
  ACTIVE: "Active",
  PAST_DUE: "Past due",
};

export const STATUS_CLASS: Record<SubscriptionStatus, string> = {
  TRIALING: "bg-brand-tint text-brand-navy",
  ACTIVE: "bg-success/15 text-success",
  PAST_DUE: "bg-warning/20 text-warning-foreground",
};

/** Platform audit actions in plain words. */
export const AUDIT_LABEL: Record<string, string> = {
  "platform_admin.granted": "Admin access granted (command line)",
  "platform_admin.revoked": "Admin access removed (command line)",
  "subscription.trial_extended": "Trial extended",
  "subscription.payment_recorded": "Payment recorded",
  "business.suspended": "Business suspended",
  "business.unsuspended": "Suspension lifted",
  "plan.updated": "Plan changed",
};
