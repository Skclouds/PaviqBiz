import { api, v1 } from "@/services/api-client";
import type { ApiSuccess } from "@/types/api";
import type { Dashboard, PeriodKey } from "@/types/dashboard";

export const dashboardService = {
  get: async (period: PeriodKey, signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Dashboard>>(v1("/dashboard"), { query: { period }, signal })).data,
};
