import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type {
  AdjustResult,
  InventoryListParams,
  InventorySummary,
  InventoryTransaction,
  StockAdjustInput,
} from "@/types/inventory";
import type { Product } from "@/types/sale";

export const inventoryService = {
  list: (params: InventoryListParams, signal?: AbortSignal) =>
    api.get<Paginated<Product>>(v1("/inventory"), { query: { ...params }, signal }),

  summary: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<InventorySummary>>(v1("/inventory/summary"), { signal })).data,

  /** Returns the whole envelope: its message says whether stock actually changed. */
  adjust: (productId: string, input: StockAdjustInput) =>
    api.post<ApiSuccess<AdjustResult>>(v1(`/inventory/${productId}/adjust`), input),

  transactions: (
    productId: string,
    params: { page?: number; page_size?: number },
    signal?: AbortSignal,
  ) =>
    api.get<Paginated<InventoryTransaction>>(v1(`/inventory/${productId}/transactions`), {
      query: params,
      signal,
    }),
};
