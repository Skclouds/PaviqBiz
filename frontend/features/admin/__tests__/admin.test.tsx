import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminGate } from "@/features/admin/admin-session";
import { BusinessesView } from "@/features/admin/components/businesses-view";
import { AuditList } from "@/features/admin/components/audit-view";
import { adminService } from "@/services/admin-service";
import { authService } from "@/services/auth-service";
import type { SessionData } from "@/types/auth";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

afterEach(() => vi.restoreAllMocks());

const person = (platform: SessionData["platform_role"]): SessionData => ({
  user: { id: "u1", email: "a@b.in", email_verified: true, full_name: "Asha", created_at: "", locale: "en" },
  organization: null,
  memberships: [],
  platform_role: platform,
  platform_permissions: platform ? ["platform:businesses:view"] : [],
}); // prettier-ignore

describe("AdminGate", () => {
  it("lets platform staff in", async () => {
    vi.spyOn(authService, "me").mockResolvedValue(person("SUPPORT"));
    render(<AdminGate>console</AdminGate>);
    expect(await screen.findByText("console")).toBeInTheDocument();
  });

  it("shows business owners a plain 'not available' page", async () => {
    vi.spyOn(authService, "me").mockResolvedValue(person(null));
    render(<AdminGate>console</AdminGate>);
    expect(await screen.findByText("This page isn't available")).toBeInTheDocument();
    expect(screen.queryByText("console")).not.toBeInTheDocument();
  });
});

describe("BusinessesView", () => {
  it("lists businesses and filters by status", async () => {
    vi.spyOn(adminService, "overview").mockResolvedValue({
      businesses: 3,
      trialing: 1,
      paying: 1,
      past_due: 1,
      suspended: 0,
      revenue_this_month: "4990.00",
    });
    const list = vi.spyOn(adminService, "businesses").mockResolvedValue({
      data: [
        {
          id: "b1", name: "Ganesh Kirana", city: "Pune", state: "Maharashtra",
          created_at: "2026-10-01T10:00:00Z", owner_name: "Ravi", owner_email: "ravi@example.com",
          members: 2, plan_code: "GROWTH", plan_name: "Growth", status: "TRIALING",
          trial_ends_at: "2026-10-15T10:00:00Z", current_period_end: null, suspended: false,
        },
      ],
      pagination: { page: 1, page_size: 25, total: 1, total_pages: 1 },
    }); // prettier-ignore
    render(<BusinessesView />);

    const row = await screen.findByRole("link", { name: /Ganesh Kirana/ });
    expect(row).toHaveAttribute("href", "/admin/businesses/b1");
    expect(within(row).getByText("Trial")).toBeInTheDocument();
    expect(screen.getByText("₹4,990")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Past due" }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { search: "", status: "PAST_DUE", page: 1 },
        expect.anything(),
      ),
    );
  });
});

describe("AuditList", () => {
  it("names the action, the business and the staff member", () => {
    render(
      <AuditList
        entries={[
          {
            id: "a1", action: "business.suspended", admin_name: "Asha", organization_id: "b1",
            organization_name: "Ganesh Kirana", details: { reason: "Chargeback" },
            ip_address: "10.0.0.1", created_at: "2026-10-09T10:00:00Z",
          },
        ]} // prettier-ignore
        error={undefined}
        onRetry={() => undefined}
      />,
    );
    expect(screen.getByText("Business suspended")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ganesh Kirana" })).toHaveAttribute(
      "href",
      "/admin/businesses/b1",
    );
    expect(screen.getByText("reason: Chargeback")).toBeInTheDocument();
  });
});
