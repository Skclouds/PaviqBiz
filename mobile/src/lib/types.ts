/** Mirrors the parts of the PaviqBiz API this app uses (backend/app/schemas). Money values are
 * decimal strings, never floats; dates are ISO strings. */

export type Role = "OWNER" | "STAFF";
export type Locale = "en" | "hi" | "mr";

export interface ApiSuccess<T> {
  data: T;
  message?: string | null;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  email_verified: boolean;
  locale: Locale;
}

export interface Membership {
  organization_id: string;
  organization_name: string;
  role: Role;
}

/** The business's plan, as the session carries it (backend SessionSubscriptionOut). */
export interface SessionSubscription {
  plan_code: string;
  plan_name: string;
  status: "TRIALING" | "ACTIVE" | "PAST_DUE";
  features: string[];
  trial_ends_at: string | null;
  current_period_end: string | null;
  grace_ends_at: string | null;
  renewal_paid: boolean;
}

export interface ActiveOrganization {
  id: string;
  name: string;
  role: Role;
  permissions: string[];
  /** Optional so an older server (or test data) without it still works. */
  subscription?: SessionSubscription;
  suspended: boolean;
  suspension_reason: string | null;
}

export interface Session {
  user: User;
  organization: ActiveOrganization | null;
  memberships: Membership[];
}

export interface Tokens {
  access_token: string;
  access_expires_at: string;
  refresh_token: string;
  refresh_expires_at: string;
  token_type: "Bearer";
}

export interface MobileSession {
  session: Session;
  tokens: Tokens;
}

/** GET /dashboard (Phase 9). A block is null when the person may not see it. */
export interface Dashboard {
  period: { key: string; label: string; date_from: string; date_to: string };
  sales: { total: string; count: number; previous_total: string } | null;
  payments: { received: string; count: number; previous_received: string } | null;
  expenses: { total: string; count: number; previous_total: string } | null;
  dues: {
    outstanding: string;
    overdue: string;
    overdue_count: number;
    top_customers: { customer_id: string | null; name: string; outstanding: string }[];
  } | null;
  inventory: { tracked: number; low_stock: number; out_of_stock: number } | null;
}

// ---- Daily selling (Mobile M2) --------------------------------------------------------------

export interface Paginated<T> {
  data: T[];
  pagination: { page: number; page_size: number; total: number; total_pages: number };
}

export type PaymentMethod = "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
export const PAYMENT_METHODS: PaymentMethod[] = ["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE", "OTHER"];

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  is_archived: boolean;
}

export interface CustomerInput {
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  city?: string;
  state?: string;
}

export interface Product {
  id: string;
  name: string;
  kind: "PRODUCT" | "SERVICE";
  sku: string | null;
  unit: string;
  price: string;
  tax_rate: string;
  track_stock: boolean;
  stock_quantity: string;
  is_out_of_stock: boolean;
}

export interface SaleSummary {
  id: string;
  display_number: string;
  invoice_number: string;
  customer: { id: string; name: string; phone: string | null } | null;
  sale_date: string;
  due_date: string | null;
  status: "COMPLETED" | "CANCELLED";
  payment_status: "UNPAID" | "PARTIAL" | "PAID";
  is_overdue: boolean;
  total: string;
  amount_paid: string;
  balance_due: string;
  item_count: number;
}

export interface SaleLine {
  product_id: string | null;
  description: string;
  unit: string | null;
  quantity: string;
  unit_price: string;
  discount: string;
  tax_rate: string;
  taxable_amount: string;
  tax_amount: string;
  total: string;
}

export interface Payment {
  id: string;
  sale_id: string;
  payment_date: string;
  amount: string;
  method: PaymentMethod;
  reference: string | null;
  is_voided: boolean;
}

export interface GstTotals {
  supply_type: "INTRA" | "INTER";
  state_tax_name: string;
  place_of_supply_label: string | null;
  subtotal: string;
  discount_total: string;
  tax_total: string;
  cgst_total: string;
  sgst_total: string;
  igst_total: string;
  total: string;
}

export interface Sale extends SaleSummary, GstTotals {
  notes: string | null;
  cancel_reason: string | null;
  items: (SaleLine & { id: string })[];
  payments: Payment[];
}

/** POST /sales/preview: worked out by the server, nothing saved. */
export interface SalePreview extends GstTotals {
  items: SaleLine[];
}

export interface SalesTotals {
  count: number;
  total_sales: string;
  amount_paid: string;
  outstanding: string;
}

// ---- Store operations (Mobile M3) -----------------------------------------------------------

export type FollowUpKind = "WHATSAPP" | "CALL" | "SMS" | "EMAIL" | "VISIT" | "NOTE";
export const FOLLOWUP_KINDS: FollowUpKind[] = ["CALL", "WHATSAPP", "VISIT", "SMS", "EMAIL", "NOTE"];
export type PromiseOutcome = "PENDING" | "KEPT" | "BROKEN" | "CANCELLED";
export type CollectionView = "all" | "overdue" | "due_today" | "promised" | "broken";

export interface CollectionRow {
  customer_id: string;
  name: string;
  phone: string | null;
  outstanding: string;
  overdue: string;
  open_invoices: number;
  days_late: number | null;
  last_payment_date: string | null;
  promise: { id: string; amount: string; promised_date: string; outcome: PromiseOutcome; paid_towards: string } | null;
}

export interface CollectionsSummary {
  customers_owing: number;
  outstanding: string;
  overdue: string;
  promises_due_today: number;
  broken_promises: number;
}

export interface PromiseInfo {
  id: string;
  amount: string;
  made_on: string;
  promised_date: string;
  note: string | null;
  outcome: PromiseOutcome;
  paid_towards: string;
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
  promise: PromiseInfo | null;
  promises: PromiseInfo[];
  followups: FollowUp[];
}

export interface Reminder {
  tone: "friendly" | "firm";
  message: string;
  phone: string | null;
  whatsapp_number: string | null;
}

export interface StockItem extends Product {
  reorder_level: string | null;
  is_low_stock: boolean;
}

export interface StockMove {
  id: string;
  movement: "OPENING" | "RECEIVED" | "PURCHASE" | "PURCHASE_REVERSAL" | "SALE" | "SALE_REVERSAL" | "ADJUSTMENT";
  quantity: string;
  balance_after: string;
  reason: string | null;
  created_by_name: string | null;
  created_at: string;
}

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
}

export interface ExpenseSummary {
  count: number;
  total: string;
  gst_total: string;
}

export type TaskPriority = "LOW" | "MEDIUM" | "HIGH";
export interface Task {
  id: string;
  title: string;
  description: string | null;
  status: "TODO" | "IN_PROGRESS" | "DONE";
  priority: TaskPriority;
  due_date: string | null;
  is_overdue: boolean;
  assignee: { id: string; full_name: string } | null;
  customer: { id: string; name: string } | null;
  can_edit: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  city: string | null;
  balance_due: string;
}

export interface PurchaseSummary {
  id: string;
  display_number: string;
  bill_number: string | null;
  supplier: { id: string; name: string; gstin: string | null };
  bill_date: string;
  due_date: string | null;
  status: "COMPLETED" | "CANCELLED";
  payment_status: "UNPAID" | "PARTIAL" | "PAID";
  is_overdue: boolean;
  total: string;
  amount_paid: string;
  balance_due: string;
}

export interface PurchaseTotalsBlock {
  supply_type: "INTRA" | "INTER";
  subtotal: string;
  discount_total: string;
  tax_total: string;
  cgst_total: string;
  sgst_total: string;
  igst_total: string;
  total: string;
}

export interface PurchaseLine {
  description: string;
  quantity: string;
  unit_cost: string;
  tax_rate: string;
  total: string;
}

export interface Purchase extends PurchaseSummary, PurchaseTotalsBlock {
  notes: string | null;
  cancel_reason: string | null;
  items: (PurchaseLine & { id: string })[];
  payments: { id: string; payment_date: string; amount: string; method: PaymentMethod; reference: string | null; voided_at: string | null }[];
}

export interface PurchasePreview extends PurchaseTotalsBlock {
  items: PurchaseLine[];
}

// ---- Business insight (Mobile M4) -----------------------------------------------------------

export type ReportColumnType = "text" | "money" | "number" | "quantity" | "date" | "month" | "percent";
export type ReportCell = string | number | null;

/** Every report has this one table shape (GET /reports/{kind}); labels come from the server. */
export interface Report {
  kind: string;
  title: string;
  date_from: string | null;
  date_to: string | null;
  columns: { key: string; label: string; type: ReportColumnType; summed: boolean }[];
  rows: Record<string, ReportCell>[];
  totals: Record<string, ReportCell> | null;
  notes: string[];
}

export interface AppNotification {
  id: string;
  kind: "TASK_ASSIGNED" | "TASK_REMINDER" | "LOW_STOCK" | "PROMISE_DUE" | "PROMISE_BROKEN";
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AssistantStatus {
  available: boolean;
  reason: "ok" | "not_configured" | "not_in_plan" | "limit_reached";
  questions_used: number;
  questions_limit: number | null;
  areas: string[];
}

export interface AssistantAction {
  id: string;
  kind: "CREATE_TASK";
  summary: string;
  status: "PROPOSED" | "CONFIRMED" | "CANCELLED" | "FAILED";
  error: string | null;
}

export interface AssistantMessage {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  sources: { tool: string; label: string; period: string | null }[];
  actions: AssistantAction[];
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  updated_at: string;
}

export interface ConversationDetail extends Conversation {
  messages: AssistantMessage[];
}

export interface AskResult {
  conversation: Conversation;
  question: AssistantMessage;
  answer: AssistantMessage;
}
