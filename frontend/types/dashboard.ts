/** Mirrors backend/app/schemas/dashboard.py. Money values are decimal strings. A section is
 * null when the signed-in user isn't allowed to see it (e.g. staff and business expenses). */
import type { InventorySummary } from "@/types/inventory";
import type { PaymentMethod } from "@/types/sale";

export type PeriodKey = "today" | "week" | "month" | "last_month" | "year";

export interface DashboardPeriod {
  key: PeriodKey;
  label: string;
  date_from: string;
  date_to: string;
  previous_from: string;
  previous_to: string;
  bucket: "day" | "month";
}

export interface SalesBlock {
  total: string;
  count: number;
  average: string;
  previous_total: string;
  previous_count: number;
}

export interface PaymentsBlock {
  received: string;
  count: number;
  previous_received: string;
  by_method: { method: PaymentMethod; total: string }[];
}

export interface ExpensesBlock {
  total: string;
  count: number;
  previous_total: string;
  top_categories: { category_id: string; name: string; total: string }[];
}

export interface CashFlowBlock {
  cash_in: string;
  cash_out: string;
  expenses: string;
  /** Null for people who may not see supplier payments. */
  paid_to_suppliers: string | null;
  net: string;
  previous_net: string;
}

export interface SupplierDue {
  supplier_id: string;
  name: string;
  owed: string;
  overdue: string;
}

/** What the business owes suppliers (Phase 14), all time. */
export interface PayablesBlock {
  owed: string;
  overdue: string;
  overdue_count: number;
  top_suppliers: SupplierDue[];
}

export interface CustomerDue {
  customer_id: string | null;
  name: string;
  outstanding: string;
  overdue: string;
}

export interface DuesBlock {
  outstanding: string;
  overdue: string;
  overdue_count: number;
  top_customers: CustomerDue[];
}

export interface TopProduct {
  product_id: string | null;
  name: string;
  unit: string | null;
  quantity: string;
  revenue: string;
}

export interface TrendPoint {
  start: string;
  sales: string | null;
  received: string | null;
  expenses: string | null;
}

export interface Dashboard {
  period: DashboardPeriod;
  sales: SalesBlock | null;
  payments: PaymentsBlock | null;
  expenses: ExpensesBlock | null;
  cash_flow: CashFlowBlock | null;
  dues: DuesBlock | null;
  payables: PayablesBlock | null;
  customers: { total_active: number; new_in_period: number } | null;
  inventory: InventorySummary | null;
  top_products: TopProduct[] | null;
  trend: TrendPoint[];
}
