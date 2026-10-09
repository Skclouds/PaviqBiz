/** Mirrors backend/app/schemas/inventory.py. Quantities are decimal strings ("12.5", "-3"). */
import type { Product } from "@/types/sale";

export type StockMovement = "OPENING" | "RECEIVED" | "SALE" | "SALE_REVERSAL" | "ADJUSTMENT";

export type StockStatusFilter = "all" | "low" | "out";

export interface InventoryListParams {
  q?: string;
  status?: StockStatusFilter;
  sort?: "name" | "stock" | "-stock";
  page?: number;
  page_size?: number;
}

export interface InventorySummary {
  tracked: number;
  low_stock: number;
  out_of_stock: number;
}

export type AdjustMode = "add" | "remove" | "set";

export interface StockAdjustInput {
  mode: AdjustMode;
  quantity: string;
  reason?: string;
}

export interface InventoryTransaction {
  id: string;
  movement: StockMovement;
  quantity: string;
  balance_after: string;
  reason: string | null;
  sale_id: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface AdjustResult {
  product: Product;
  /** null when a stock count already matched. */
  transaction: InventoryTransaction | null;
}
