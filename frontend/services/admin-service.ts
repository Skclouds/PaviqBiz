import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type {
  AdminPlan,
  AuditEntry,
  BusinessDetail,
  BusinessFilter,
  BusinessRow,
  ManualPaymentInput,
  PlanUpdateInput,
  PlatformOverview,
} from "@/types/admin";

/** Platform admin console (Phase 19): PaviqLabs staff only; the API refuses everyone else. */
export const adminService = {
  overview: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<PlatformOverview>>(v1("/admin/overview"), { signal })).data,

  businesses: (
    params: { search?: string; status?: BusinessFilter; page?: number },
    signal?: AbortSignal,
  ) =>
    api.get<Paginated<BusinessRow>>(v1("/admin/businesses"), {
      query: { ...params, page_size: 25 },
      signal,
    }),

  business: async (id: string, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<BusinessDetail>>(v1(`/admin/businesses/${id}`), { signal })).data,

  extendTrial: async (id: string, days: number, note: string) =>
    (
      await api.post<ApiSuccess<BusinessDetail>>(v1(`/admin/businesses/${id}/extend-trial`), {
        days,
        note,
      })
    ).data,

  recordPayment: async (id: string, input: ManualPaymentInput) =>
    (await api.post<ApiSuccess<BusinessDetail>>(v1(`/admin/businesses/${id}/payments`), input))
      .data,

  suspend: async (id: string, reason: string) =>
    (await api.post<ApiSuccess<BusinessDetail>>(v1(`/admin/businesses/${id}/suspend`), { reason }))
      .data,

  unsuspend: async (id: string, note: string) =>
    (await api.post<ApiSuccess<BusinessDetail>>(v1(`/admin/businesses/${id}/unsuspend`), { note }))
      .data,

  plans: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<AdminPlan[]>>(v1("/admin/plans"), { signal })).data,

  updatePlan: async (id: string, input: PlanUpdateInput) =>
    (await api.patch<ApiSuccess<AdminPlan[]>>(v1(`/admin/plans/${id}`), input)).data,

  audit: async (organizationId?: string, signal?: AbortSignal) =>
    (
      await api.get<ApiSuccess<AuditEntry[]>>(v1("/admin/audit"), {
        query: { organization_id: organizationId },
        signal,
      })
    ).data,
};
