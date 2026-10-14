import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "@/app/(public)/page";
import { BillingShowcase } from "@/features/marketing/components/billing-showcase";
import { PricingSection } from "@/features/marketing/components/pricing-section";
import { Walkthrough } from "@/features/marketing/components/walkthrough";
import { MARKETING_NAV } from "@/features/marketing/nav";
import { resetLocaleStore, setLocale } from "@/lib/i18n/store";
import { ApiError } from "@/services/api-client";
import { publicService } from "@/services/public-service";
import type { PublicPlan, PublicPricing } from "@/types/public";

const hidden = (code: string, name: string, features: PublicPlan["features"], free = false): PublicPlan => ({
  code, name, description: `${name} plan`, price_monthly: null, price_yearly: null,
  max_members: null, max_sales_per_month: null, max_ai_questions_per_month: null,
  features, is_free: free,
}); // prettier-ignore

// Before publication: names and features only, no prices or limits.
const unpublished: PublicPricing = {
  published: false,
  plans: [
    hidden("STARTER", "Starter", [], true),
    hidden("GROWTH", "Growth", ["PURCHASES", "MESSAGING", "AI_ASSISTANT"]),
    hidden("PRO", "Pro", ["PURCHASES", "MESSAGING", "AI_ASSISTANT"]),
  ],
  trial_days: null,
  trial_plan_name: null,
  grace_days: null,
  gst_invoices: false,
  online_payment: "unavailable",
  support_email: null,
  assistant_available: false,
};

// Shaped like the API's answer; deliberately unusual numbers so nothing can be hardcoded.
const published: PublicPricing = {
  published: true,
  plans: [
    {
      code: "STARTER", name: "Starter", description: "For trying things out", price_monthly: "0.00",
      price_yearly: "0.00", max_members: 3, max_sales_per_month: 77, max_ai_questions_per_month: null,
      features: [], is_free: true,
    },
    {
      code: "GROWTH", name: "Growth", description: "For a busy counter", price_monthly: "611.00",
      price_yearly: "6110.00", max_members: 7, max_sales_per_month: null,
      max_ai_questions_per_month: 300, features: ["PURCHASES", "MESSAGING", "AI_ASSISTANT"],
      is_free: false,
    },
  ],
  trial_days: 21,
  trial_plan_name: "Growth",
  grace_days: 9,
  gst_invoices: true,
  online_payment: "razorpay",
  support_email: "help@paviqlabs.example",
  assistant_available: true,
}; // prettier-ignore

beforeEach(() => {
  publicService.resetCache();
  resetLocaleStore();
  document.cookie = "pb_locale=; max-age=0; path=/";
});
afterEach(() => vi.restoreAllMocks());

describe("PricingSection", () => {
  it("shows the plans and what they include, but no prices or limits until published", async () => {
    vi.spyOn(publicService, "pricing").mockResolvedValue(unpublished);
    const { container } = render(<PricingSection />);
    expect(await screen.findByRole("heading", { name: "Growth" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pro" })).toBeInTheDocument();
    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.getAllByText("Price announced soon")).toHaveLength(2);
    expect(screen.getAllByText("AI business assistant").length).toBe(3);
    expect(container.textContent).not.toMatch(/₹\s?[1-9]/);
    expect(container.textContent).not.toMatch(/\d+ sales a month|\d+ people|-day free trial/);
    expect(screen.getAllByRole("link", { name: "Start for free" })[0]).toHaveAttribute(
      "href",
      "/signup",
    );
    expect(screen.getByText(/Online payment for paid plans will open soon/)).toBeInTheDocument();
    expect(screen.getByText(/after a short grace period/)).toBeInTheDocument();
  });

  it("shows exactly the published plans, limits and terms", async () => {
    vi.spyOn(publicService, "pricing").mockResolvedValue(published);
    render(<PricingSection />);
    const table = await screen.findByRole("table", { name: "Plans compared" });
    const t = within(table);
    expect(t.getByText("₹611")).toBeInTheDocument();
    expect(t.getByText(/₹6,110 a year/)).toBeInTheDocument();
    expect(t.getByText("3 people")).toBeInTheDocument();
    expect(t.getByText("77 sales a month")).toBeInTheDocument();
    expect(t.getByText("No limit on sales")).toBeInTheDocument();
    expect(t.getByText("300 questions a month")).toBeInTheDocument();
    expect(t.getByText(/21-day free trial of Growth/)).toBeInTheDocument();
    for (const link of t.getAllByRole("link")) expect(link).toHaveAttribute("href", "/signup");
    expect(screen.getByText(/keep its features for 9 more days/)).toBeInTheDocument();
    expect(screen.getByText(/Prices include GST/)).toBeInTheDocument();
    expect(screen.getByText(/Razorpay's secure checkout/)).toBeInTheDocument();
    expect(screen.queryByText(/most popular/i)).not.toBeInTheDocument();
  });

  it("recovers when the plans can't be loaded", async () => {
    const pricing = vi
      .spyOn(publicService, "pricing")
      .mockRejectedValueOnce(new ApiError(503, "DATABASE_ERROR", "Down"))
      .mockResolvedValue(unpublished);
    render(<PricingSection />);
    expect(await screen.findByText(/couldn't load the plans/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("heading", { name: "Growth" })).toBeInTheDocument();
    expect(pricing).toHaveBeenCalledTimes(2);
  });
});

describe("Walkthrough", () => {
  it("switches steps by click and keyboard", () => {
    render(<Walkthrough />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(6);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("₹6,142.50");

    fireEvent.click(screen.getByRole("tab", { name: /See what's due/ }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Still due₹2,142.50");

    fireEvent.keyDown(screen.getByRole("tab", { selected: true }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Customer's account");
    fireEvent.keyDown(screen.getByRole("tab", { selected: true }), { key: "End" });
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Stock & today");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Example data");
  });
});

describe("BillingShowcase", () => {
  it("cycles through the scenes continuously, and can be driven by hand", () => {
    vi.useFakeTimers();
    try {
      render(<BillingShowcase />);
      expect(screen.getByText("Customer pays by UPI")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(4300));
      expect(screen.getByText("Cash at the counter")).toBeInTheDocument();

      expect(screen.queryByRole("button", { name: /pause|play/i })).not.toBeInTheDocument();
      fireEvent.mouseEnter(screen.getByRole("figure"));
      act(() => vi.advanceTimersByTime(4300));
      expect(screen.getByText("GST invoice ready")).toBeInTheDocument(); // hovering doesn't stop it

      fireEvent.click(screen.getByRole("button", { name: "Polite reminder sent" }));
      expect(screen.getByRole("button", { name: "Polite reminder sent" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByText(/only to customers who agreed/)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(4300));
      expect(screen.getByRole("button", { name: "Polite reminder sent" })).toHaveAttribute(
        "aria-pressed",
        "false",
      ); // and it carries on from there
      expect(screen.queryByText("Illustration")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("HomePage", () => {
  it("has a real target for every nav link and CTA, and no placeholders", async () => {
    vi.spyOn(publicService, "pricing").mockResolvedValue(unpublished);
    const { container } = render(<HomePage />);
    await screen.findByRole("heading", { name: "Growth" });

    for (const item of MARKETING_NAV) {
      const id = item.href.split("#")[1];
      expect(container.querySelector(`#${id}`), item.labelKey).not.toBeNull();
    }
    expect(container.querySelector("#how-it-works")).not.toBeNull();
    for (const link of screen.getAllByRole("link", { name: /start for free/i })) {
      expect(link).toHaveAttribute("href", "/signup");
    }
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/lorem|todo|placeholder|xxx|testimonial|\d\s?cr\+|rated \d/i);
    // The AI assistant is described as coming later, not as available.
    expect(text).toMatch(/It isn't available yet/);
  });

  it("shows PaviqLabs' contact details and the logo", async () => {
    vi.spyOn(publicService, "pricing").mockResolvedValue(unpublished);
    render(<HomePage />);
    await screen.findByRole("heading", { name: "Growth" });
    for (const link of screen.getAllByRole("link", { name: "+91-9405980596" })) {
      expect(link).toHaveAttribute("href", "tel:+919405980596");
    }
    const linkedin = screen.getAllByRole("link", { name: /PaviqLabs on LinkedIn/ })[0];
    expect(linkedin).toHaveAttribute("href", "https://www.linkedin.com/company/paviqlabs/");
    expect(linkedin).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("switches every section to Hindi or Marathi", async () => {
    vi.spyOn(publicService, "pricing").mockResolvedValue(unpublished);
    const { container } = render(<HomePage />);
    await screen.findByRole("heading", { name: "Growth" });

    act(() => setLocale("hi"));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: "भरोसे के साथ अपना व्यवसाय चलाएँ। अपने ग्राहकों से जुड़े रहें।",
        }),
      ).toBeInTheDocument(),
    );
    expect(screen.getAllByText("कीमत जल्द घोषित होगी")).toHaveLength(2);
    expect(screen.getByText("मालिक हमसे जो पूछते हैं")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Start for free|Run your business|Price announced/);

    act(() => setLocale("mr"));
    await waitFor(() =>
      expect(screen.getByText("तुमचा व्यवसाय फक्त इनव्हॉइसवर चालत नाही.")).toBeInTheDocument(),
    );
    expect(screen.getAllByRole("link", { name: "मोफत सुरू करा" })[0]).toHaveAttribute(
      "href",
      "/signup",
    );
  });
});
