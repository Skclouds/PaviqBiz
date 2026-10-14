/** Mirrors backend/app/schemas/billing.py (Phase 19: what a business pays PaviqLabs). */

export type BillingCycle = "MONTHLY" | "YEARLY";
export type SubscriptionStatus = "TRIALING" | "ACTIVE" | "PAST_DUE";
export type BillingPaymentStatus = "CREATED" | "PAID" | "FAILED";
export type BillingProvider = "RAZORPAY" | "FAKE" | "MANUAL";
export type PlanFeature = "PURCHASES" | "MESSAGING" | "AI_ASSISTANT";

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  price_monthly: string;
  price_yearly: string;
  /** null = unlimited */
  max_members: number | null;
  max_sales_per_month: number | null;
  /** AI assistant answers a month (Phase 20); null = no limit. */
  max_ai_questions_per_month: number | null;
  features: PlanFeature[];
  is_free: boolean;
  is_available: boolean;
}

export interface QueuedPeriod {
  plan_name: string;
  cycle: BillingCycle;
  period_start: string | null;
  period_end: string | null;
}

export interface Subscription {
  plan: Plan;
  status: SubscriptionStatus;
  cycle: BillingCycle | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  grace_ends_at: string | null;
  queued: QueuedPeriod[];
}

export interface PlanUsage {
  members: number;
  pending_invitations: number;
  max_members: number | null;
  sales_this_month: number;
  max_sales_per_month: number | null;
}

export interface Quote {
  plan_code: string;
  cycle: BillingCycle;
  list_price: string;
  credit: string;
  amount: string;
  starts: "now" | "after";
  starts_on: string | null;
  blocked_reason: string | null;
}

export interface BillingSummary {
  subscription: Subscription;
  usage: PlanUsage;
  plans: Plan[];
  quotes: Quote[];
  payment_mode: "razorpay" | "fake" | "disabled";
  gst_invoices: boolean;
  support_email: string | null;
}

export interface Checkout {
  payment_id: string;
  provider: "razorpay" | "fake";
  key_id: string | null;
  order_id: string;
  amount: string;
  amount_paise: number;
  currency: "INR";
  plan_name: string;
  cycle: BillingCycle;
  starts: "now" | "after";
  business_name: string;
  prefill_name: string;
  prefill_email: string;
}

export interface BillingPayment {
  id: string;
  plan_name: string;
  cycle: BillingCycle;
  status: BillingPaymentStatus;
  provider: BillingProvider;
  list_price: string;
  credit: string;
  amount: string;
  invoice_number: string | null;
  period_start: string | null;
  period_end: string | null;
  paid_at: string | null;
  failure_reason: string | null;
  reference: string | null;
  created_at: string;
}

export interface PaymentResult {
  payment: BillingPayment;
  subscription: Subscription;
}

/** The plan summary carried in every session (for upgrade prompts and banners). */
export interface SessionSubscription {
  plan_code: string;
  plan_name: string;
  status: SubscriptionStatus;
  features: PlanFeature[];
  trial_ends_at: string | null;
  current_period_end: string | null;
  grace_ends_at: string | null;
  renewal_paid: boolean;
}
