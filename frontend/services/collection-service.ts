import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type {
  CollectionListParams,
  CollectionRow,
  CollectionsSummary,
  CustomerCollections,
  FollowUp,
  FollowUpKind,
  PaymentPromise,
  Reminder,
  ReminderTone,
  Statement,
} from "@/types/collection";

export const collectionService = {
  list: (params: CollectionListParams, signal?: AbortSignal) =>
    api.get<Paginated<CollectionRow>>(v1("/collections"), { query: { ...params }, signal }),

  summary: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<CollectionsSummary>>(v1("/collections/summary"), { signal })).data,

  statement: async (
    customerId: string,
    range: { date_from?: string; date_to?: string },
    signal?: AbortSignal,
  ) =>
    (
      await api.get<ApiSuccess<Statement>>(v1(`/customers/${customerId}/statement`), {
        query: range,
        signal,
      })
    ).data,

  forCustomer: async (customerId: string, signal?: AbortSignal) =>
    (
      await api.get<ApiSuccess<CustomerCollections>>(v1(`/customers/${customerId}/collections`), {
        signal,
      })
    ).data,

  reminder: async (customerId: string, tone: ReminderTone, signal?: AbortSignal) =>
    (
      await api.get<ApiSuccess<Reminder>>(v1(`/customers/${customerId}/reminder`), {
        query: { tone },
        signal,
      })
    ).data,

  promise: async (
    customerId: string,
    input: { amount: string; promised_date: string; note?: string },
  ) =>
    (await api.post<ApiSuccess<PaymentPromise>>(v1(`/customers/${customerId}/promises`), input))
      .data,

  cancelPromise: async (promiseId: string, reason?: string) =>
    (
      await api.post<ApiSuccess<PaymentPromise>>(v1(`/collections/promises/${promiseId}/cancel`), {
        reason,
      })
    ).data,

  followUp: async (customerId: string, input: { kind: FollowUpKind; note?: string }) =>
    (await api.post<ApiSuccess<FollowUp>>(v1(`/customers/${customerId}/followups`), input)).data,
};
