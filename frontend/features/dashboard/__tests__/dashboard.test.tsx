import { fireEvent, render, screen } from "@testing-library/react";
import { ShoppingCart } from "lucide-react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { TopDuesCard } from "@/features/dashboard/components/breakdowns";
import { MetricCard } from "@/features/dashboard/components/metric-card";
import { TrendChart } from "@/features/dashboard/components/trend-chart";
import { bucketLabel, niceMax, parsePeriod, percentChange } from "@/features/dashboard/metrics";
import type { TrendPoint } from "@/types/dashboard";

beforeAll(() => {
  // jsdom has no layout; give the chart a width.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        this.cb([{ contentRect: { width: 600 } } as ResizeObserverEntry], this as never);
      }
      disconnect() {}
    },
  );
});

describe("dashboard metrics", () => {
  it("computes percentage change, and nothing when there is no baseline", () => {
    expect(percentChange("1500.00", "1000.00")).toBe(50);
    expect(percentChange("500.00", "1000.00")).toBe(-50);
    expect(percentChange("100.00", "0.00")).toBeNull();
    // A negative baseline (net cash flow) still reads the right way round.
    expect(percentChange("-50.00", "-100.00")).toBe(50);
  });

  it("rounds axis maxima up to friendly numbers", () => {
    expect(niceMax(0)).toBe(1000);
    expect(niceMax(2340)).toBe(2500);
    expect(niceMax(87000)).toBe(100000);
    expect(niceMax(1000)).toBe(1000);
  });

  it("labels buckets and falls back to this month for unknown periods", () => {
    expect(bucketLabel("2026-10-09", "day")).toBe("9 Oct");
    expect(bucketLabel("2026-04-01", "month")).toMatch(/^Apr/);
    expect(parsePeriod("week")).toBe("week");
    expect(parsePeriod("decade")).toBe("month");
    expect(parsePeriod(null)).toBe("month");
  });
});

describe("MetricCard", () => {
  it("colours a rise as good for sales and bad for expenses", () => {
    const { rerender } = render(
      <MetricCard label="Sales" value="₹1,500" icon={ShoppingCart} change={50} comparedWith="x" />,
    );
    expect(screen.getByText("+50%")).toHaveClass("text-success");
    rerender(
      <MetricCard
        label="Expenses"
        value="₹1,500"
        icon={ShoppingCart}
        change={50}
        higherIsBetter={false}
        comparedWith="x"
      />,
    );
    expect(screen.getByText("+50%")).toHaveClass("text-destructive");
  });

  it("says so when there is nothing to compare with", () => {
    render(<MetricCard label="Sales" value="₹100" icon={ShoppingCart} change={null} />);
    expect(screen.getByText("Nothing to compare with yet")).toBeInTheDocument();
  });
});

const points: TrendPoint[] = [
  { start: "2026-10-08", sales: "100.00", received: "50.00", expenses: null },
  { start: "2026-10-09", sales: "300.00", received: "0.00", expenses: null },
];

describe("TrendChart", () => {
  it("only shows the series the user may see, with a legend", () => {
    render(<TrendChart points={points} bucket="day" />);
    expect(screen.getByText("Sales")).toBeInTheDocument();
    expect(screen.getByText("Received")).toBeInTheDocument();
    expect(screen.queryByText("Expenses")).toBeNull();
    expect(screen.getByRole("img", { name: /sales, received/ })).toBeInTheDocument();
  });

  it("has a table view with every value", () => {
    render(<TrendChart points={points} bucket="day" />);
    fireEvent.click(screen.getByRole("button", { name: /Table/ }));
    expect(screen.getByRole("cell", { name: "9 Oct" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "₹300" })).toBeInTheDocument();
  });

  it("says when there's no activity", () => {
    render(
      <TrendChart
        points={[{ start: "2026-10-09", sales: "0.00", received: "0.00", expenses: "0.00" }]}
        bucket="day"
      />,
    );
    expect(screen.getByText("No activity in this period yet")).toBeInTheDocument();
  });
});

describe("TopDuesCard", () => {
  it("links customers and flags overdue amounts", () => {
    render(
      <TopDuesCard
        dues={{
          outstanding: "1200.00",
          overdue: "900.00",
          overdue_count: 1,
          top_customers: [
            { customer_id: "c1", name: "Ravi Kumar", outstanding: "900.00", overdue: "900.00" },
            {
              customer_id: null,
              name: "Walk-in customers",
              outstanding: "300.00",
              overdue: "0.00",
            },
          ],
        }}
      />,
    );
    expect(screen.getByRole("link", { name: "Ravi Kumar" })).toHaveAttribute(
      "href",
      "/customers/c1",
    );
    expect(screen.getByText("₹900 overdue")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Walk-in customers" })).toBeNull();
  });
});
