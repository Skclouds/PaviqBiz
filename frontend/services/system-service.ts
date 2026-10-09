import { api } from "@/services/api-client";

export interface HealthResponse {
  status: "ok";
}

export const systemService = {
  getHealth: (signal?: AbortSignal) =>
    api.get<HealthResponse>("/health", { signal, timeoutMs: 5_000 }),
};
