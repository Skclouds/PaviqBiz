/** Mirrors backend/app/schemas/admin.py (Phase 19 platform admin console). */
import type {
  BillingCycle,
  BillingPayment,
  Plan,
  PlanFeature,
  PlanUsage,
  Subscription,
  SubscriptionStatus,
} from "@/types/billing";

export type PlatformRole = "ADMIN" | "SUPPORT";
export type PlatformPermission =
  | "platform:businesses:view"
  | "platform:billing:view"
  | "platform:subscriptions:manage"
  | "platform:businesses:suspend"
  | "platform:plans:manage"
  | "platform:audit:view";

export interface PlatformOverview {
  businesses: number;
  trialing: number;
  paying: number;
  past_due: number;
  suspended: number;
  revenue_this_month: string;
}

export interface BusinessRow {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  created_at: string;
  owner_name: string | null;
  owner_email: string | null;
  members: number;
  plan_code: string;
  plan_name: string;
  status: SubscriptionStatus;
  trial_ends_at: string | null;
  current_period_end: string | null;
  suspended: boolean;
}

export type BusinessFilter = "" | SubscriptionStatus | "SUSPENDED";

export interface BusinessDetail {
  id: string;
  name: string;
  business_type: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  gstin: string | null;
  created_at: string;
  suspended_at: string | null;
  suspension_reason: string | null;
  owners: { full_name: string; email: string; email_verified: boolean }[];
  subscription: Subscription;
  usage: PlanUsage;
  payments: BillingPayment[];
  total_paid: string;
}

export interface ManualPaymentInput {
  plan_code: string;
  cycle: BillingCycle;
  amount: string;
  reference?: string;
  note: string;
}

export interface AdminPlan extends Plan {
  businesses: number;
}

export interface PlanUpdateInput {
  name?: string;
  description?: string;
  price_monthly?: string;
  price_yearly?: string;
  max_members?: number | null;
  max_sales_per_month?: number | null;
  max_ai_questions_per_month?: number | null;
  features?: PlanFeature[];
  is_available?: boolean;
  note: string;
}

export interface AuditEntry {
  id: string;
  action: string;
  admin_name: string | null;
  organization_id: string | null;
  organization_name: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}
