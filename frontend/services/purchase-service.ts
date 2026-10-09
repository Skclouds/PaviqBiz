import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type { ActivityEntry } from "@/types/auth";
import type {
  Purchase,
  PurchaseInput,
  PurchaseListParams,
  PurchaseSummary,
  PurchaseTotals,
  Supplier,
  SupplierInput,
  SupplierListParams,
  SupplierPayment,
  SupplierPaymentInput,
  SupplierTotals,
} from "@/types/purchase";

export const supplierService = {
  list: (params: SupplierListParams, signal?: AbortSignal) =>
    api.get<Paginated<Supplier>>(v1("/suppliers"), { query: { ...params }, signal }),

  get: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Supplier>>(v1(`/suppliers/${id}`), { signal })).data,

  totals: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<SupplierTotals>>(v1(`/suppliers/${id}/totals`), { signal })).data,

  payments: (id: string, params: { page?: number; page_size?: number }, signal?: AbortSignal) =>
    api.get<Paginated<SupplierPayment>>(v1(`/suppliers/${id}/payments`), {
      query: params,
      signal,
    }),

  create: async (input: SupplierInput) =>
    (await api.post<ApiSuccess<Supplier>>(v1("/suppliers"), input)).data,

  update: async (id: string, input: Partial<SupplierInput>) =>
    (await api.patch<ApiSuccess<Supplier>>(v1(`/suppliers/${id}`), input)).data,

  archive: async (id: string) =>
    (await api.delete<ApiSuccess<Supplier>>(v1(`/suppliers/${id}`))).data,

  restore: async (id: string) =>
    (await api.post<ApiSuccess<Supplier>>(v1(`/suppliers/${id}/restore`))).data,

  activity: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<ActivityEntry[]>>(v1(`/suppliers/${id}/activity`), { signal })).data,
};

export const purchaseService = {
  list: (params: PurchaseListParams, signal?: AbortSignal) =>
    api.get<Paginated<PurchaseSummary>>(v1("/purchases"), { query: { ...params }, signal }),

  summary: async (
    params: { supplier_id?: string; date_from?: string; date_to?: string },
    signal?: AbortSignal,
  ) =>
    (await api.get<ApiSuccess<PurchaseTotals>>(v1("/purchases/summary"), { query: params, signal }))
      .data,

  get: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Purchase>>(v1(`/purchases/${id}`), { signal })).data,

  create: async (input: PurchaseInput) =>
    (await api.post<ApiSuccess<Purchase>>(v1("/purchases"), input)).data,

  replace: async (id: string, input: PurchaseInput) =>
    (await api.put<ApiSuccess<Purchase>>(v1(`/purchases/${id}`), input)).data,

  cancel: async (id: string, reason: string) =>
    (await api.post<ApiSuccess<Purchase>>(v1(`/purchases/${id}/cancel`), { reason })).data,

  activity: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<ActivityEntry[]>>(v1(`/purchases/${id}/activity`), { signal })).data,

  /** Returns the updated bill (with its payments). */
  pay: async (id: string, input: SupplierPaymentInput) =>
    (await api.post<ApiSuccess<Purchase>>(v1(`/purchases/${id}/payments`), input)).data,

  /** Returns the updated bill. */
  voidPayment: async (paymentId: string, reason: string) =>
    (
      await api.post<ApiSuccess<Purchase>>(v1(`/supplier-payments/${paymentId}/void`), {
        reason,
      })
    ).data,
};
