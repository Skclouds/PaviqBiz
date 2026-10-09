"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";

import { openRazorpay } from "@/features/billing/razorpay";
import { ApiError } from "@/services/api-client";
import { billingService } from "@/services/billing-service";
import type { BillingCycle, Checkout, PaymentResult } from "@/types/billing";

/** What's actually happening, shown as-is (no simulated progress). */
export type CheckoutStage = "idle" | "starting" | "paying" | "confirming";

const TEST_SIGNATURE = "fake-success"; // accepted only by the development payment provider

function message(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/**
 * Starting a plan payment: the server creates the order (and works out the amount), Razorpay
 * takes the payment, the server confirms it. In test mode (no Razorpay) a dialog stands in for
 * Razorpay's window and no money moves.
 */
export function usePlanCheckout(onPaid: (result: PaymentResult) => void) {
  const [stage, setStage] = useState<CheckoutStage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [testCheckout, setTestCheckout] = useState<Checkout | null>(null);

  const confirm = useCallback(
    async (checkout: Checkout, paymentId: string, signature: string) => {
      setStage("confirming");
      try {
        const result = await billingService.verify(checkout.payment_id, paymentId, signature);
        toast.success(`Payment received. You're on the ${result.payment.plan_name} plan.`);
        onPaid(result);
      } catch (e) {
        setError(
          message(
            e,
            "We couldn't confirm the payment yet. If money was taken, it will show here within a few minutes.",
          ),
        );
      } finally {
        setStage("idle");
      }
    },
    [onPaid],
  );

  const start = useCallback(
    async (planCode: string, cycle: BillingCycle, description: string) => {
      setError(null);
      setStage("starting");
      let checkout: Checkout;
      try {
        checkout = await billingService.checkout(planCode, cycle);
      } catch (e) {
        setError(message(e, "We couldn't start the payment. Please try again."));
        setStage("idle");
        return;
      }
      setStage("paying");
      if (checkout.provider === "fake") {
        setTestCheckout(checkout);
        return;
      }
      let outcome;
      try {
        outcome = await openRazorpay(checkout, description, (reason) => {
          // Kept for the billing history; Razorpay lets them try again in the same window.
          void billingService.reportFailure(checkout.payment_id, reason).catch(() => undefined);
        });
      } catch {
        setError("We couldn't open the payment window. Check your connection and try again.");
        setStage("idle");
        return;
      }
      if (outcome.kind === "dismissed") {
        setStage("idle");
        toast.info(
          "Payment window closed. If you did complete the payment, it will show here shortly.",
        );
        return;
      }
      await confirm(checkout, outcome.paymentId, outcome.signature);
    },
    [confirm],
  );

  const completeTest = useCallback(async () => {
    if (!testCheckout) return;
    const checkout = testCheckout;
    setTestCheckout(null);
    await confirm(checkout, `pay_test_${checkout.order_id.slice(-12)}`, TEST_SIGNATURE);
  }, [testCheckout, confirm]);

  const failTest = useCallback(async () => {
    if (!testCheckout) return;
    const checkout = testCheckout;
    setTestCheckout(null);
    setStage("idle");
    try {
      await billingService.reportFailure(checkout.payment_id, "Test payment declined");
    } catch {
      // Only the history entry is lost; nothing was charged.
    }
    setError("The test payment was declined. Nothing was charged. You can try again.");
  }, [testCheckout]);

  const cancelTest = useCallback(() => {
    setTestCheckout(null);
    setStage("idle");
  }, []);

  return { stage, error, setError, start, testCheckout, completeTest, failTest, cancelTest };
}
