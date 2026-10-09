/** Mirrors backend/app/schemas/expense.py. Money values are decimal strings. */
import type { PaymentMethod } from "@/types/sale";

export interface ExpenseCategory {
  id: string;
  name: string;
  is_archived: boolean;
}

export interface Expense {
  id: string;
  expense_date: string;
  category: ExpenseCategory;
  amount: string;
  gst_amount: string;
  payee: string | null;
  payment_method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  created_at: string;
}

export interface ExpenseInput {
  expense_date: string;
  category_id: string;
  amount: string;
  gst_amount: string;
  payment_method: PaymentMethod;
  payee: string;
  reference: string;
  notes: string;
}

export interface ExpenseListParams {
  q?: string;
  category_id?: string;
  payment_method?: PaymentMethod;
  date_from?: string;
  date_to?: string;
  sort?: "-expense_date" | "expense_date" | "-amount" | "amount";
  page?: number;
  page_size?: number;
}

export interface ExpenseSummary {
  count: number;
  total: string;
  gst_total: string;
  by_category: { category_id: string; name: string; count: number; total: string }[];
  by_method: { method: PaymentMethod; count: number; total: string }[];
}
