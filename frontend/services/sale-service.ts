import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type { ActivityEntry } from "@/types/auth";
import type {
  Payment,
  PaymentInput,
  PaymentListParams,
  PaymentsSummary,
  Product,
  ProductInput,
  ProductListParams,
  Sale,
  SaleInput,
  SaleListParams,
  SalesTotals,
  SaleSummary,
} from "@/types/sale";

export const productService = {
  list: (params: ProductListParams, signal?: AbortSignal) =>
    api.get<Paginated<Product>>(v1("/products"), { query: { ...params }, signal }),

  create: async (input: ProductInput) =>
    (await api.post<ApiSuccess<Product>>(v1("/products"), input)).data,

  update: async (id: string, input: Partial<ProductInput>) =>
    (await api.patch<ApiSuccess<Product>>(v1(`/products/${id}`), input)).data,

  archive: async (id: string) =>
    (await api.delete<ApiSuccess<Product>>(v1(`/products/${id}`))).data,

  restore: async (id: string) =>
    (await api.post<ApiSuccess<Product>>(v1(`/products/${id}/restore`))).data,
};

export const saleService = {
  list: (params: SaleListParams, signal?: AbortSignal) =>
    api.get<Paginated<SaleSummary>>(v1("/sales"), { query: { ...params }, signal }),

  summary: async (
    params: { customer_id?: string; date_from?: string; date_to?: string },
    signal?: AbortSignal,
  ) =>
    (await api.get<ApiSuccess<SalesTotals>>(v1("/sales/summary"), { query: params, signal })).data,

  get: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Sale>>(v1(`/sales/${id}`), { signal })).data,

  create: async (input: SaleInput) => (await api.post<ApiSuccess<Sale>>(v1("/sales"), input)).data,

  replace: async (id: string, input: SaleInput) =>
    (await api.put<ApiSuccess<Sale>>(v1(`/sales/${id}`), input)).data,

  cancel: async (id: string, reason: string) =>
    (await api.post<ApiSuccess<Sale>>(v1(`/sales/${id}/cancel`), { reason })).data,

  activity: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<ActivityEntry[]>>(v1(`/sales/${id}/activity`), { signal })).data,

  /** Returns the updated sale (with its payments). */
  recordPayment: async (id: string, input: PaymentInput) =>
    (await api.post<ApiSuccess<Sale>>(v1(`/sales/${id}/payments`), input)).data,
};

export const paymentService = {
  list: (params: PaymentListParams, signal?: AbortSignal) =>
    api.get<Paginated<Payment>>(v1("/payments"), { query: { ...params }, signal }),

  summary: async (
    params: { customer_id?: string; date_from?: string; date_to?: string },
    signal?: AbortSignal,
  ) =>
    (await api.get<ApiSuccess<PaymentsSummary>>(v1("/payments/summary"), { query: params, signal }))
      .data,

  /** Returns the updated sale. */
  void: async (id: string, reason: string) =>
    (await api.post<ApiSuccess<Sale>>(v1(`/payments/${id}/void`), { reason })).data,
};
