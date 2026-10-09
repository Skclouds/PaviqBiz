import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type { ActivityEntry } from "@/types/auth";
import type { Customer, CustomerFacets, CustomerInput, CustomerListParams } from "@/types/customer";

export const customerService = {
  list: (params: CustomerListParams, signal?: AbortSignal) =>
    api.get<Paginated<Customer>>(v1("/customers"), { query: { ...params }, signal }),

  facets: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<CustomerFacets>>(v1("/customers/facets"), { signal })).data,

  get: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Customer>>(v1(`/customers/${id}`), { signal })).data,

  create: async (input: CustomerInput) =>
    (await api.post<ApiSuccess<Customer>>(v1("/customers"), input)).data,

  update: async (id: string, input: Partial<CustomerInput>) =>
    (await api.patch<ApiSuccess<Customer>>(v1(`/customers/${id}`), input)).data,

  archive: async (id: string) =>
    (await api.delete<ApiSuccess<Customer>>(v1(`/customers/${id}`))).data,

  restore: async (id: string) =>
    (await api.post<ApiSuccess<Customer>>(v1(`/customers/${id}/restore`))).data,

  activity: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<ActivityEntry[]>>(v1(`/customers/${id}/activity`), { signal })).data,
};
