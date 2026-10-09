import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CategoryBreakdown } from "@/features/expenses/components/category-breakdown";
import type { ExpenseSummary } from "@/types/expense";

const summary: ExpenseSummary = {
  count: 3,
  total: "20000.00",
  gst_total: "0.00",
  by_category: [
    { category_id: "rent", name: "Rent", count: 1, total: "15000.00" },
    { category_id: "fuel", name: "Transport & fuel", count: 2, total: "5000.00" },
  ],
  by_method: [],
};

describe("CategoryBreakdown", () => {
  it("shows every value as text, not only as a bar", () => {
    render(<CategoryBreakdown summary={summary} onSelect={vi.fn()} />);
    const rent = screen.getByRole("button", { name: /^Rent:/ });
    expect(rent).toHaveAccessibleName("Rent: ₹15,000, 75% of spending, 1 expense");
    expect(rent).toHaveTextContent("₹15,000");
    expect(rent).toHaveTextContent("75%");
    expect(screen.getByRole("button", { name: /^Transport/ })).toHaveTextContent("25%");
  });

  it("filters by category and toggles off", () => {
    const onSelect = vi.fn();
    const { rerender } = render(<CategoryBreakdown summary={summary} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: /^Rent:/ }));
    expect(onSelect).toHaveBeenLastCalledWith("rent");

    rerender(<CategoryBreakdown summary={summary} selectedId="rent" onSelect={onSelect} />);
    const rent = screen.getByRole("button", { name: /^Rent:/ });
    expect(rent).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(rent);
    expect(onSelect).toHaveBeenLastCalledWith(undefined);
  });
});
