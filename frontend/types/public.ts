/** Mirrors backend/app/schemas/public.py (landing page pricing). */
import type { PlanFeature } from "@/types/billing";

export interface PublicPlan {
  code: string;
  name: string;
  description: string;
  /** null while pricing isn't published (then limits are withheld too: don't show them). */
  price_monthly: string | null;
  price_yearly: string | null;
  /** null = no limit (only meaningful when published) */
  max_members: number | null;
  max_sales_per_month: number | null;
  max_ai_questions_per_month: number | null;
  features: PlanFeature[];
  is_free: boolean;
}

export interface PublicPricing {
  /** false until PaviqLabs approves prices: then `plans` is empty and terms are withheld. */
  published: boolean;
  plans: PublicPlan[];
  trial_days: number | null;
  trial_plan_name: string | null;
  grace_days: number | null;
  gst_invoices: boolean;
  online_payment: "razorpay" | "test" | "unavailable";
  support_email: string | null;
  assistant_available: boolean;
}
