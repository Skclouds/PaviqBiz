import { api, v1 } from "@/services/api-client";
import type { ApiSuccess } from "@/types/api";
import type { PublicPricing } from "@/types/public";

let pricing: Promise<PublicPricing> | null = null;

/** Public website data (no sign-in). */
export const publicService = {
  /**
   * Plans from the same table billing enforces. Several landing-page sections need it, so one
   * request is shared; a failed request is forgotten so "Try again" really retries.
   */
  pricing: (): Promise<PublicPricing> => {
    pricing ??= api
      .get<ApiSuccess<PublicPricing>>(v1("/public/pricing"), { skipAuthRefresh: true })
      .then((r) => r.data)
      .catch((error: unknown) => {
        pricing = null;
        throw error;
      });
    return pricing;
  },

  /** For tests. */
  resetCache: () => {
    pricing = null;
  },
};
