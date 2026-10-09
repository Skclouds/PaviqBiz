/**
 * Razorpay Standard Checkout (Phase 19). The script is loaded only when an owner starts a real
 * payment. Razorpay collects the card/UPI details in its own window: they never pass through
 * PaviqBiz. What it hands back (payment id + signature) is checked by our server, which then asks
 * Razorpay itself before granting anything.
 */
import type { Checkout } from "@/types/billing";

const SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open(): void;
  on(
    event: "payment.failed",
    handler: (response: { error?: { description?: string } }) => void,
  ): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

let loading: Promise<void> | null = null;

export function loadRazorpay(): Promise<void> {
  if (typeof window !== "undefined" && window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      reject(new Error("Razorpay could not be loaded"));
    };
    document.head.append(script);
  });
  return loading;
}

export type CheckoutOutcome =
  { kind: "paid"; paymentId: string; signature: string } | { kind: "dismissed" };

/**
 * Opens Checkout and resolves when the person pays or closes it. A failed attempt (declined card,
 * expired UPI request) is reported through `onFailure`; Razorpay lets them try again in the same
 * window, so it doesn't end the checkout.
 */
export async function openRazorpay(
  checkout: Checkout,
  description: string,
  onFailure: (reason: string | null) => void,
): Promise<CheckoutOutcome> {
  await loadRazorpay();
  const Razorpay = window.Razorpay;
  if (!Razorpay) throw new Error("Razorpay could not be loaded");
  return new Promise<CheckoutOutcome>((resolve) => {
    const instance = new Razorpay({
      key: checkout.key_id,
      order_id: checkout.order_id,
      amount: checkout.amount_paise,
      currency: checkout.currency,
      name: "PaviqBiz",
      description,
      prefill: { name: checkout.prefill_name, email: checkout.prefill_email },
      notes: { business: checkout.business_name },
      theme: { color: "#0d1f4f" },
      handler: (response: RazorpaySuccess) =>
        resolve({
          kind: "paid",
          paymentId: response.razorpay_payment_id,
          signature: response.razorpay_signature,
        }),
      modal: { ondismiss: () => resolve({ kind: "dismissed" }), confirm_close: true },
    });
    instance.on("payment.failed", (response) => onFailure(response.error?.description ?? null));
    instance.open();
  });
}
