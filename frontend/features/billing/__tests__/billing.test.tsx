import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BillingSettings } from "@/features/billing/components/billing-settings";
import { PlanBanner } from "@/features/billing/components/plan-banner";
import { SuspendedNotice } from "@/features/billing/components/suspended-notice";
import { quoteAction, statusSentence, yearlySaving } from "@/features/billing/plan-info";
import { billingService } from "@/services/billing-service";
import type { Permission } from "@/types/auth";
import type { BillingSummary, Plan, Quote, SessionSubscription } from "@/types/billing";

const session = {
  permissions: ["billing:manage"] as Permission[],
  subscription: null as SessionSubscription | null,
  suspended: false,
  reason: null as string | null,
  reload: vi.fn(async () => undefined),
  switchOrganization: vi.fn(async () => undefined),
  logout: vi.fn(async () => undefined),
};

vi.mock("@/features/auth/session-provider", () => ({
  useSession: () => ({
    can: (p: Permission) => session.permissions.includes(p),
    reload: session.reload,
    switchOrganization: session.switchOrganization,
    logout: session.logout,
    session: {
      memberships: [
        { organization_id: "o1", organization_name: "Shree Kirana", role: "OWNER" },
        { organization_id: "o2", organization_name: "Second Shop", role: "OWNER" },
      ],
    },
    organization: {
      id: "o1",
      name: "Shree Kirana",
      subscription: session.subscription,
      suspended: session.suspended,
      suspension_reason: session.reason,
    },
  }),
}));

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();

const plans: Plan[] = [
  {
    id: "p1", code: "STARTER", name: "Starter", description: "Getting started", price_monthly: "0.00",
    price_yearly: "0.00", max_members: 2, max_sales_per_month: 50, max_ai_questions_per_month: null, features: [], is_free: true,
    is_available: true,
  },
  {
    id: "p2", code: "GROWTH", name: "Growth", description: "Busy shop", price_monthly: "499.00",
    price_yearly: "4990.00", max_members: 5, max_sales_per_month: 1000, max_ai_questions_per_month: 200,
    features: ["PURCHASES", "MESSAGING"], is_free: false, is_available: true,
  },
  {
    id: "p3", code: "PRO", name: "Pro", description: "Larger teams", price_monthly: "999.00",
    price_yearly: "9990.00", max_members: 20, max_sales_per_month: null, max_ai_questions_per_month: 1000,
    features: ["PURCHASES", "MESSAGING"], is_free: false, is_available: true,
  },
]; // prettier-ignore

const quote = (plan: string, cycle: "MONTHLY" | "YEARLY", extra: Partial<Quote> = {}): Quote => {
  const p = plans.find((x) => x.code === plan)!;
  const price = cycle === "YEARLY" ? p.price_yearly : p.price_monthly;
  return {
    plan_code: plan, cycle, list_price: price, credit: "0.00", amount: price, starts: "now",
    starts_on: day(0), blocked_reason: null, ...extra,
  }; // prettier-ignore
};

function summary(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return {
    subscription: {
      plan: plans[1], status: "TRIALING", cycle: null, trial_ends_at: day(10),
      current_period_start: null, current_period_end: null, grace_ends_at: null, queued: [],
    }, // prettier-ignore
    usage: {
      members: 1,
      pending_invitations: 1,
      max_members: 5,
      sales_this_month: 900,
      max_sales_per_month: 1000,
    },
    plans,
    quotes: [
      quote("GROWTH", "MONTHLY"),
      quote("GROWTH", "YEARLY"),
      quote("PRO", "MONTHLY"),
      quote("PRO", "YEARLY"),
    ],
    payment_mode: "fake",
    gst_invoices: true,
    support_email: "billing@paviqlabs.com",
    ...overrides,
  };
}

beforeEach(() => {
  session.permissions = ["billing:manage"];
  session.subscription = null;
  session.suspended = false;
  session.reason = null;
});
afterEach(() => vi.restoreAllMocks());

describe("plan wording", () => {
  it("explains yearly savings and each kind of quote", () => {
    expect(yearlySaving(plans[1])).toBe("2 months free"); // 499 × 12 − 4990 = 998
    expect(yearlySaving(plans[0])).toBeNull();

    const upgrade = quoteAction(
      quote("PRO", "MONTHLY", { credit: "480.00", amount: "519.00" }),
      plans[2],
      "GROWTH",
      "ACTIVE",
    );
    expect(upgrade.label).toBe("Upgrade for ₹519");
    expect(upgrade.note).toContain("₹480 credit");

    const renew = quoteAction(
      quote("GROWTH", "MONTHLY", { starts: "after" }),
      plans[1],
      "GROWTH",
      "ACTIVE",
    );
    expect(renew.label).toBe("Renew for ₹499");
    expect(renew.note).toMatch(/^Starts on /);

    const blocked = quoteAction(
      quote("PRO", "MONTHLY", { blocked_reason: "You're on yearly billing." }),
      plans[2],
      "GROWTH",
      "ACTIVE",
    );
    expect(blocked).toEqual({ label: "Not available now", note: "You're on yearly billing." });
  });

  it("describes a past-due plan honestly", () => {
    const text = statusSentence(
      {
        ...summary().subscription,
        status: "PAST_DUE",
        current_period_end: day(-2),
        grace_ends_at: day(5),
      },
      "Growth",
    );
    expect(text).toContain("ended on");
    expect(text).toContain("free Starter plan");
  });
});

describe("BillingSettings", () => {
  it("shows the plan, usage, prices and an empty history", async () => {
    vi.spyOn(billingService, "summary").mockResolvedValue(summary());
    vi.spyOn(billingService, "payments").mockResolvedValue([]);
    render(<BillingSettings />);

    expect(await screen.findByText(/Free trial of Growth until/)).toBeInTheDocument();
    expect(screen.getByText(/Test mode/)).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Sales recorded this month" })).toHaveAttribute(
      "aria-valuenow",
      "900",
    );
    expect(screen.getByText("No payments yet")).toBeInTheDocument();
    expect(screen.getByText(/Prices include GST/)).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Yearly" }));
    fireEvent.click(screen.getByRole("tab", { name: "Yearly" }));
    expect(await screen.findByText("₹4,990")).toBeInTheDocument();
  });

  it("confirms the amount, takes a test payment and refreshes", async () => {
    vi.spyOn(billingService, "summary").mockResolvedValue(summary());
    vi.spyOn(billingService, "payments").mockResolvedValue([]);
    const checkout = vi.spyOn(billingService, "checkout").mockResolvedValue({
      payment_id: "bp1", provider: "fake", key_id: null, order_id: "order_fake_123456789012",
      amount: "999.00", amount_paise: 99900, currency: "INR", plan_name: "Pro", cycle: "MONTHLY",
      starts: "now", business_name: "Shree Kirana", prefill_name: "Anil", prefill_email: "a@b.in",
    }); // prettier-ignore
    const verify = vi.spyOn(billingService, "verify").mockResolvedValue({
      payment: {} as never,
      subscription: summary().subscription,
    });
    render(<BillingSettings />);

    fireEvent.click(await screen.findByRole("button", { name: "Choose Pro" }));
    const confirm = await screen.findByRole("dialog");
    expect(within(confirm).getByText("To pay now")).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole("button", { name: "Pay ₹999" }));

    await waitFor(() => expect(checkout).toHaveBeenCalledWith("PRO", "MONTHLY"));
    fireEvent.click(await screen.findByRole("button", { name: "Complete test payment" }));
    await waitFor(() =>
      expect(verify).toHaveBeenCalledWith("bp1", "pay_test_123456789012", "fake-success"),
    );
    await waitFor(() => expect(session.reload).toHaveBeenCalled());
  });

  it("explains a declined test payment", async () => {
    vi.spyOn(billingService, "summary").mockResolvedValue(summary());
    vi.spyOn(billingService, "payments").mockResolvedValue([]);
    vi.spyOn(billingService, "checkout").mockResolvedValue({
      payment_id: "bp1", provider: "fake", key_id: null, order_id: "order_fake_1", amount: "499.00",
      amount_paise: 49900, currency: "INR", plan_name: "Growth", cycle: "MONTHLY", starts: "now",
      business_name: "Shree Kirana", prefill_name: "Anil", prefill_email: "a@b.in",
    }); // prettier-ignore
    const failed = vi.spyOn(billingService, "reportFailure").mockResolvedValue({} as never);
    render(<BillingSettings />);

    fireEvent.click(await screen.findByRole("button", { name: "Choose Growth" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Pay ₹499" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Decline payment" }));
    expect(await screen.findByText(/test payment was declined/)).toBeInTheDocument();
    expect(failed).toHaveBeenCalledWith("bp1", "Test payment declined");
  });

  it("disables buying when online payment is off and says how to pay", async () => {
    vi.spyOn(billingService, "summary").mockResolvedValue(summary({ payment_mode: "disabled" }));
    vi.spyOn(billingService, "payments").mockResolvedValue([]);
    render(<BillingSettings />);
    expect(
      await screen.findByText(/billing@paviqlabs.com to pay by bank transfer/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose Pro" })).toBeDisabled();
  });
});

describe("PlanBanner", () => {
  const base: SessionSubscription = {
    plan_code: "GROWTH", plan_name: "Growth", status: "TRIALING", features: [],
    trial_ends_at: day(3), current_period_end: null, grace_ends_at: null, renewal_paid: false,
  }; // prettier-ignore

  it("warns owners before the trial ends", () => {
    session.subscription = base;
    render(<PlanBanner />);
    expect(screen.getByText(/Your free trial of Growth ends on/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Choose a plan" })).toHaveAttribute(
      "href",
      "/settings?tab=billing",
    );
  });

  it("stays quiet for staff, long trials and already-renewed plans", () => {
    session.subscription = base;
    session.permissions = [];
    const { container, rerender } = render(<PlanBanner />);
    expect(container).toBeEmptyDOMElement();

    session.permissions = ["billing:manage"];
    session.subscription = { ...base, trial_ends_at: day(12) };
    rerender(<PlanBanner />);
    expect(container).toBeEmptyDOMElement();

    session.subscription = {
      ...base,
      status: "ACTIVE",
      current_period_end: day(2),
      renewal_paid: true,
    };
    rerender(<PlanBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is urgent during grace", () => {
    session.subscription = {
      ...base,
      status: "PAST_DUE",
      current_period_end: day(-1),
      grace_ends_at: day(6),
    };
    render(<PlanBanner />);
    expect(screen.getByText("Your Growth plan has ended.")).toBeInTheDocument();
  });
});

describe("SuspendedNotice", () => {
  it("explains the suspension and offers other businesses", () => {
    session.suspended = true;
    session.reason = "Chargeback under review";
    render(<SuspendedNotice />);
    expect(screen.getByRole("heading", { name: "Shree Kirana is suspended" })).toBeInTheDocument();
    expect(screen.getByText("Reason: Chargeback under review")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Second Shop/ }));
    expect(session.switchOrganization).toHaveBeenCalledWith("o2");
  });
});
