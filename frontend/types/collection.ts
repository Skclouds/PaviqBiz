/** Mirrors backend/app/schemas/collection.py (Phase 15). Money values are decimal strings. */

export type PromiseStatus = "ACTIVE" | "CANCELLED";
export type PromiseOutcome = "PENDING" | "KEPT" | "BROKEN" | "CANCELLED";
export type FollowUpKind = "WHATSAPP" | "CALL" | "SMS" | "EMAIL" | "VISIT" | "NOTE";
export type ReminderTone = "friendly" | "firm";

export interface StatementEntry {
  date: string;
  kind: "sale" | "payment";
  reference: string;
  description: string;
  sale_id: string;
  debit: string | null;
  credit: string | null;
  balance: string;
}

export interface OpenInvoice {
  sale_id: string;
  invoice_number: string;
  sale_date: string;
  due_date: string | null;
  total: string;
  paid: string;
  balance: string;
  days_overdue: number | null;
}

export interface Ageing {
  not_due: string;
  d1_30: string;
  d31_60: string;
  d61_90: string;
  over_90: string;
}

export interface Statement {
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
  };
  date_from: string;
  date_to: string;
  as_of: string;
  opening_balance: string;
  total_billed: string;
  total_received: string;
  closing_balance: string;
  entries: StatementEntry[];
  open_invoices: OpenInvoice[];
  ageing: Ageing;
  outstanding: string;
}

export interface PaymentPromise {
  id: string;
  customer_id: string;
  amount: string;
  made_on: string;
  promised_date: string;
  note: string | null;
  status: PromiseStatus;
  outcome: PromiseOutcome;
  paid_towards: string;
  created_by_name: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

export interface FollowUp {
  id: string;
  kind: FollowUpKind;
  note: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface CustomerCollections {
  customer_id: string;
  outstanding: string;
  overdue: string;
  open_invoices: number;
  overdue_invoices: number;
  days_late: number | null;
  last_payment_date: string | null;
  promise: PaymentPromise | null;
  promises: PaymentPromise[];
  followups: FollowUp[];
}

export interface Reminder {
  tone: ReminderTone;
  message: string;
  phone: string | null;
  whatsapp_number: string | null;
  outstanding: string;
  overdue: string;
}

export type CollectionView = "all" | "overdue" | "due_today" | "promised" | "broken";

export interface CollectionListParams {
  view?: CollectionView;
  q?: string;
  sort?: "-overdue" | "-outstanding" | "-days_late" | "name";
  page?: number;
  page_size?: number;
}

export interface CollectionRow {
  customer_id: string;
  name: string;
  phone: string | null;
  outstanding: string;
  overdue: string;
  open_invoices: number;
  days_late: number | null;
  last_payment_date: string | null;
  last_followup_at: string | null;
  last_followup_kind: FollowUpKind | null;
  promise: {
    id: string;
    amount: string;
    promised_date: string;
    outcome: PromiseOutcome;
    paid_towards: string;
  } | null;
}

export interface CollectionsSummary {
  customers_owing: number;
  outstanding: string;
  overdue: string;
  overdue_customers: number;
  promised_pending: string;
  promises_due_today: number;
  promises_due_today_amount: string;
  broken_promises: number;
}
