import { api, v1 } from "@/services/api-client";
import { fetchPdf } from "@/services/document-service";
import type { ApiSuccess } from "@/types/api";
import type {
  BillingCycle,
  BillingPayment,
  BillingSummary,
  Checkout,
  PaymentResult,
} from "@/types/billing";

/** The business's own PaviqBiz plan and billing (Phase 19). Owners only. */
export const billingService = {
  summary: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<BillingSummary>>(v1("/billing"), { signal })).data,

  payments: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<BillingPayment[]>>(v1("/billing/payments"), { signal })).data,

  checkout: async (planCode: string, cycle: BillingCycle) =>
    (
      await api.post<ApiSuccess<Checkout>>(v1("/billing/checkout"), {
        plan_code: planCode,
        cycle,
      })
    ).data,

  /** The server checks the signature and asks Razorpay before granting anything. */
  verify: async (paymentId: string, providerPaymentId: string, signature: string) =>
    (
      await api.post<ApiSuccess<PaymentResult>>(v1(`/billing/payments/${paymentId}/verify`), {
        provider_payment_id: providerPaymentId,
        signature,
      })
    ).data,

  reportFailure: async (paymentId: string, reason: string | null) =>
    (
      await api.post<ApiSuccess<BillingPayment>>(v1(`/billing/payments/${paymentId}/failed`), {
        reason,
      })
    ).data,

  invoice: (payment: BillingPayment) =>
    fetchPdf(
      `/billing/payments/${payment.id}/invoice.pdf`,
      `PaviqBiz-${(payment.invoice_number ?? "receipt").replaceAll("/", "-")}.pdf`,
    ),
};
