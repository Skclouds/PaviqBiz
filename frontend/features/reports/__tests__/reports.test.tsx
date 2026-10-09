import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { formatCell, ReportTable } from "@/features/reports/components/report-table";
import { ReportsView } from "@/features/reports/components/reports-view";
import { matchPreset, presetRange } from "@/features/reports/config";
import type { Report } from "@/types/report";

vi.mock("@/features/auth/session-provider", () => ({
  useSession: () => ({ can: () => false }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/reports",
  useSearchParams: () => new URLSearchParams(),
}));

describe("date range presets (Indian financial year)", () => {
  it("handles months, quarters and financial years", () => {
    const oct9 = new Date(2026, 9, 9);
    expect(presetRange("this_month", oct9)).toEqual({ from: "2026-10-01", to: "2026-10-09" });
    expect(presetRange("last_month", oct9)).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(presetRange("this_quarter", oct9)).toEqual({ from: "2026-10-01", to: "2026-10-09" });
    expect(presetRange("this_fy", oct9)).toEqual({ from: "2026-04-01", to: "2026-10-09" });
    expect(presetRange("last_fy", oct9)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
  });

  it("knows January–March belongs to the previous financial year", () => {
    const feb = new Date(2027, 1, 15);
    expect(presetRange("this_quarter", feb).from).toBe("2027-01-01");
    expect(presetRange("this_fy", feb).from).toBe("2026-04-01");
    expect(presetRange("last_month", new Date(2027, 0, 10))).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("recognises a preset range, or reports custom dates", () => {
    const oct9 = new Date(2026, 9, 9);
    expect(matchPreset("2026-09-01", "2026-09-30", oct9)).toBe("last_month");
    expect(matchPreset("2026-09-05", "2026-09-30", oct9)).toBeNull();
  });
});

describe("formatCell", () => {
  it("formats each column type", () => {
    expect(formatCell("125000.5", "money")).toBe("₹1,25,000.50");
    expect(formatCell(1234, "number")).toBe("1,234");
    expect(formatCell("12.5", "quantity")).toBe("12.5");
    expect(formatCell("18", "percent")).toBe("18%");
    expect(formatCell("2026-10-01", "month")).toBe("Oct 2026");
    expect(formatCell(null, "text")).toBe("—");
  });
});

const summary: Report = {
  kind: "summary",
  title: "Business summary",
  date_from: "2026-10-01",
  date_to: "2026-10-09",
  group_by: null,
  columns: [
    { key: "section", label: "Section", type: "text", summed: true },
    { key: "item", label: "Item", type: "text", summed: true },
    { key: "amount", label: "Amount", type: "money", summed: true },
  ],
  rows: [
    { section: "Sales", item: "Gross sales", amount: "2000.00" },
    { section: "Sales", item: "Discounts given", amount: "-100.00" },
    { section: "Cash flow", item: "Net cash flow", amount: "-9680.00" },
  ],
  totals: null,
  notes: [],
};

describe("ReportTable", () => {
  it("groups the summary by section", () => {
    render(<ReportTable report={summary} />);
    expect(screen.getByRole("cell", { name: "Sales" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Cash flow" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Section" })).toBeNull();
    expect(screen.getByRole("cell", { name: "-₹9,680.00" })).toBeInTheDocument();
  });

  it("adds a totals row", () => {
    render(
      <ReportTable
        report={{
          ...summary,
          kind: "payments",
          columns: [
            { key: "period", label: "Method", type: "text", summed: true },
            { key: "payments", label: "Payments", type: "number", summed: true },
            { key: "amount", label: "Amount", type: "money", summed: true },
          ],
          rows: [
            { period: "UPI", payments: 1, amount: "1000.00" },
            { period: "Cash", payments: 1, amount: "500.00" },
          ],
          totals: { period: "Total", payments: 2, amount: "1500.00" },
        }}
      />,
    );
    const footer = screen.getAllByRole("rowgroup").at(-1)!;
    expect(within(footer).getByText("Total")).toBeInTheDocument();
    expect(within(footer).getByText("₹1,500.00")).toBeInTheDocument();
  });

  it("labels the totals row plainly even when the first column is a percentage", () => {
    render(
      <ReportTable
        report={{
          ...summary,
          columns: [
            { key: "rate", label: "GST rate", type: "percent", summed: true },
            { key: "gst", label: "Total GST", type: "money", summed: true },
          ],
          rows: [{ rate: "18", gst: "54.00" }],
          totals: { rate: "Total", gst: "54.00" },
        }}
      />,
    );
    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.queryByText("Total%")).toBeNull();
  });
});

describe("ReportsView", () => {
  it("tells staff that reports are for owners", () => {
    render(<ReportsView />);
    expect(screen.getByText("Reports are for owners")).toBeInTheDocument();
  });
});
