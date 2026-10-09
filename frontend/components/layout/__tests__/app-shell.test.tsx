import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppShell } from "@/components/layout/app-shell";
import type { Permission } from "@/types/auth";

let permissions: Permission[] = [];
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@/features/auth/session-provider", () => ({
  useSession: () => ({ can: (p: Permission) => permissions.includes(p) }),
}));

function navLabels() {
  const nav = screen.getAllByRole("navigation", { name: "Main" })[0];
  return Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
}

describe("AppShell navigation", () => {
  it("hides purchases and suppliers from staff", () => {
    permissions = ["sales:view"];
    render(<AppShell>page</AppShell>);
    expect(navLabels()).toContain("Sales");
    expect(navLabels()).not.toContain("Purchases");
    expect(navLabels()).not.toContain("Suppliers");
  });

  it("shows them to owners", () => {
    permissions = ["purchases:view", "suppliers:view"];
    render(<AppShell>page</AppShell>);
    expect(navLabels()).toEqual(expect.arrayContaining(["Purchases", "Suppliers"]));
  });
});
