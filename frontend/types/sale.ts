/** Mirrors backend/app/schemas/product.py and sale.py. Money values are decimal strings. */

export type ProductKind = "PRODUCT" | "SERVICE";

export interface Product {
  id: string;
  name: string;
  kind: ProductKind;
  sku: string | null;
  unit: string;
  price: string;
  tax_rate: string;
  hsn_code: string | null;
  description: string | null;
  archived_at: string | null;
  is_archived: boolean;
  /** Stock (Phase 8). Quantities are decimal strings and can be negative (sold beyond stock). */
  track_stock: boolean;
  stock_quantity: string;
  reorder_level: string | null;
  /** Cost of one unit, before GST for GST-registered businesses (Phase 14). Always null for
   * people who may not see purchase costs. Up to 4 decimal places. */
  cost_price: string | null;
  is_low_stock: boolean;
  is_out_of_stock: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductInput {
  name: string;
  kind: ProductKind;
  sku?: string;
  unit?: string;
  price: string;
  tax_rate: string;
  hsn_code?: string;
  description?: string;
  track_stock?: boolean;
  reorder_level?: string | null;
  /** Owners only. "" or null clears it. */
  cost_price?: string | null;
  /** Create only. */
  opening_stock?: string;
}

export interface ProductListParams {
  q?: string;
  kind?: ProductKind;
  status?: "active" | "archived" | "all";
  sort?: "name" | "-name" | "-created_at" | "price" | "-price";
  page?: number;
  page_size?: number;
}

export type SaleStatus = "COMPLETED" | "CANCELLED";

export type PaymentMethod = "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";

export interface Payment {
  id: string;
  sale_id: string;
  sale_display_number: string;
  customer: { id: string; name: string } | null;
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

export interface PaymentInput {
  amount: string;
  payment_date: string;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
}

export interface PaymentListParams {
  q?: string;
  customer_id?: string;
  method?: PaymentMethod;
  date_from?: string;
  date_to?: string;
  include_voided?: boolean;
  page?: number;
  page_size?: number;
}

export interface PaymentsSummary {
  count: number;
  total: string;
  by_method: { method: PaymentMethod; count: number; total: string }[];
}
export type PaymentStatus = "UNPAID" | "PARTIAL" | "PAID";

export interface SaleCustomer {
  id: string;
  name: string;
  phone: string | null;
}

export interface SaleItem {
  id: string;
  product_id: string | null;
  description: string;
  unit: string | null;
  quantity: string;
  unit_price: string;
  discount: string;
  tax_rate: string;
  taxable_amount: string;
  tax_amount: string;
  /** tax_amount split by component (cgst + sgst + igst = tax_amount). */
  cgst_amount: string;
  sgst_amount: string;
  igst_amount: string;
  hsn_code: string | null;
  total: string;
}

/** Seller or buyer details as printed on the invoice, fixed when the sale was saved. */
export interface PartySnapshot {
  name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  gstin: string | null;
  phone: string | null;
  email: string | null;
}

export interface InvoiceCheck {
  code: string;
  message: string;
}

export type SupplyType = "INTRA" | "INTER";

export interface SaleSummary {
  id: string;
  number: number;
  display_number: string;
  invoice_number: string;
  customer: SaleCustomer | null;
  sale_date: string;
  due_date: string | null;
  status: SaleStatus;
  payment_status: PaymentStatus;
  is_overdue: boolean;
  total: string;
  amount_paid: string;
  balance_due: string;
  item_count: number;
  created_at: string;
}

export interface Sale extends SaleSummary {
  subtotal: string;
  discount_total: string;
  tax_total: string;
  notes: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  items: SaleItem[];
  payments: Payment[];
  /** GST state code, e.g. "27". */
  place_of_supply: string | null;
  place_of_supply_label: string | null;
  supply_type: SupplyType;
  /** "SGST", or "UTGST" in Union Territories without a legislature. */
  state_tax_name: string;
  cgst_total: string;
  sgst_total: string;
  igst_total: string;
  seller: PartySnapshot;
  buyer: PartySnapshot | null;
  invoice_title: string;
  invoice_checks: InvoiceCheck[];
}

export interface SaleItemInput {
  product_id: string | null;
  description: string;
  unit?: string;
  quantity: string;
  unit_price: string;
  discount: string;
  tax_rate: string;
  hsn_code?: string;
}

export interface SaleInput {
  customer_id: string | null;
  sale_date: string;
  due_date: string | null;
  notes: string;
  /** GST state code; null = worked out from the customer and your business. */
  place_of_supply: string | null;
  items: SaleItemInput[];
  /** New sales only: money taken at the counter (amount defaults to the full total). */
  payment?: { method: PaymentMethod; amount?: string; reference?: string } | null;
}

export type SalePaymentFilter = "unpaid" | "partial" | "paid" | "due" | "overdue";

export interface SaleListParams {
  q?: string;
  customer_id?: string;
  status?: "completed" | "cancelled" | "all";
  payment?: SalePaymentFilter;
  date_from?: string;
  date_to?: string;
  sort?: "-sale_date" | "sale_date" | "-total" | "total";
  page?: number;
  page_size?: number;
}

export interface SalesTotals {
  count: number;
  total_sales: string;
  total_tax: string;
  amount_paid: string;
  outstanding: string;
  overdue: string;
  overdue_count: number;
}
