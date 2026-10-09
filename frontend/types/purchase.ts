/** Mirrors backend/app/schemas/supplier.py and purchase.py (Phase 14). Money values are decimal
 * strings. */

import type { PaymentMethod, PaymentStatus } from "@/types/sale";

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  notes: string | null;
  archived_at: string | null;
  is_archived: boolean;
  /** Still owed on completed bills. */
  balance_due: string;
  created_at: string;
  updated_at: string;
}

export type SupplierInput = {
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  city?: string;
  state?: string;
  notes?: string;
};

export type SupplierSort = "name" | "-name" | "-created_at" | "-balance";

export interface SupplierListParams {
  q?: string;
  status?: "active" | "archived" | "all";
  owing?: boolean;
  sort?: SupplierSort;
  page?: number;
  page_size?: number;
}

export interface SupplierTotals {
  bills: number;
  purchased: string;
  paid: string;
  balance_due: string;
  overdue: string;
}

export type PurchaseStatus = "COMPLETED" | "CANCELLED";

export interface PurchaseItem {
  id: string;
  product_id: string | null;
  description: string;
  unit: string | null;
  hsn_code: string | null;
  quantity: string;
  unit_cost: string;
  discount: string;
  tax_rate: string;
  taxable_amount: string;
  tax_amount: string;
  cgst_amount: string;
  sgst_amount: string;
  igst_amount: string;
  total: string;
}

export interface SupplierPayment {
  id: string;
  purchase_id: string;
  purchase_display_number: string;
  supplier_id: string;
  payment_date: string;
  amount: string;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  voided_at: string | null;
  void_reason: string | null;
  is_voided: boolean;
  created_at: string;
}

export interface PurchaseSummary {
  id: string;
  number: number;
  display_number: string;
  bill_number: string | null;
  supplier: { id: string; name: string; gstin: string | null };
  bill_date: string;
  due_date: string | null;
  status: PurchaseStatus;
  payment_status: PaymentStatus;
  is_overdue: boolean;
  tax_total: string;
  total: string;
  amount_paid: string;
  balance_due: string;
  item_count: number;
  created_at: string;
}

export interface Purchase extends PurchaseSummary {
  subtotal: string;
  discount_total: string;
  supply_type: "INTRA" | "INTER";
  supplier_gstin: string | null;
  supplier_state_code: string | null;
  cgst_total: string;
  sgst_total: string;
  igst_total: string;
  notes: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  items: PurchaseItem[];
  payments: SupplierPayment[];
}

export interface PurchaseItemInput {
  product_id: string | null;
  description?: string;
  unit?: string;
  quantity: string;
  unit_cost: string;
  discount?: string;
  tax_rate?: string;
  hsn_code?: string;
}

export interface PurchaseInput {
  supplier_id: string;
  bill_number?: string | null;
  bill_date?: string;
  due_date?: string | null;
  notes?: string;
  items: PurchaseItemInput[];
  /** Create only: paid when the bill was entered. */
  payment?: { method: PaymentMethod; amount?: string; reference?: string } | null;
}

export interface SupplierPaymentInput {
  amount: string;
  payment_date: string;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
}

export interface PurchaseListParams {
  q?: string;
  supplier_id?: string;
  status?: "completed" | "cancelled" | "all";
  payment?: "unpaid" | "partial" | "paid" | "due" | "overdue";
  date_from?: string;
  date_to?: string;
  sort?: "-bill_date" | "bill_date" | "-total" | "total";
  page?: number;
  page_size?: number;
}

export interface PurchaseTotals {
  count: number;
  total: string;
  tax: string;
  paid: string;
  balance_due: string;
  overdue: string;
  overdue_count: number;
}
