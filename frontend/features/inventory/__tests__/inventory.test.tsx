import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdjustStockDialog } from "@/features/inventory/components/adjust-stock-dialog";
import { StockBadge } from "@/features/inventory/components/stock-badge";
import { exceedsStock, stockAfter } from "@/features/inventory/stock-math";
import { inventoryService } from "@/services/inventory-service";
import type { Permission } from "@/types/auth";
import type { Product } from "@/types/sale";

let permissions: Permission[] = [];
vi.mock("@/features/auth/session-provider", () => ({
  useSession: () => ({ can: (p: Permission) => permissions.includes(p) }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const bulb: Product = {
  id: "p1",
  name: "LED Bulb 9W",
  kind: "PRODUCT",
  sku: "LED-9",
  unit: "pcs",
  price: "120.00",
  tax_rate: "18.00",
  hsn_code: null,
  description: null,
  archived_at: null,
  is_archived: false,
  track_stock: true,
  stock_quantity: "12",
  reorder_level: "5",
  cost_price: null,
  is_low_stock: false,
  is_out_of_stock: false,
  created_at: "2026-10-01T10:00:00Z",
  updated_at: "2026-10-01T10:00:00Z",
};

describe("stock maths", () => {
  it("matches the server's exact 3-decimal arithmetic", () => {
    expect(stockAfter("12", "add", "0.1")).toBe("12.1");
    expect(stockAfter("0.3", "remove", "0.1")).toBe("0.2"); // no floating-point drift
    expect(stockAfter("2", "remove", "5")).toBe("-3");
    expect(stockAfter("-3", "add", "1.25")).toBe("-1.75");
    expect(stockAfter("12", "set", "7.5")).toBe("7.5");
    expect(stockAfter("12", "add", "1.0001")).toBeNull();
    expect(stockAfter("12", "add", "abc")).toBeNull();
  });

  it("knows when a sale would take more than is in stock", () => {
    expect(exceedsStock("3", "4")).toBe(true);
    expect(exceedsStock("3", "3")).toBe(false);
    expect(exceedsStock("-1", "0.5")).toBe(true);
    expect(exceedsStock("3", "")).toBe(false);
  });
});

describe("StockBadge", () => {
  it("shows out / low / in stock", () => {
    const { rerender } = render(<StockBadge product={{ ...bulb, is_out_of_stock: true }} />);
    expect(screen.getByText("Out of stock")).toBeInTheDocument();
    rerender(<StockBadge product={{ ...bulb, is_low_stock: true }} />);
    expect(screen.getByText("Low stock")).toBeInTheDocument();
    rerender(<StockBadge product={bulb} />);
    expect(screen.getByText("In stock")).toBeInTheDocument();
  });
});

describe("AdjustStockDialog", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("lets owners remove stock, previews the result and sends it", async () => {
    permissions = ["inventory:receive", "inventory:adjust"];
    const adjust = vi.spyOn(inventoryService, "adjust").mockResolvedValue({
      data: { product: { ...bulb, stock_quantity: "9" }, transaction: null },
    });
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(
      <AdjustStockDialog
        target={{ product: bulb, mode: "remove" }}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByRole("tab", { name: "Remove" })).toHaveAttribute("aria-selected", "true");
    fireEvent.change(screen.getByLabelText(/Quantity to remove/), { target: { value: "3" } });
    expect(screen.getByText("9 pcs")).toBeInTheDocument(); // New stock preview
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Damaged" } });
    fireEvent.click(screen.getByRole("button", { name: /Remove from stock/ }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(adjust).toHaveBeenCalledWith("p1", { mode: "remove", quantity: "3", reason: "Damaged" });
    expect(onClose).toHaveBeenCalled();
  });

  it("validates the quantity before calling the API", () => {
    permissions = ["inventory:receive", "inventory:adjust"];
    const adjust = vi.spyOn(inventoryService, "adjust");
    render(
      <AdjustStockDialog
        target={{ product: bulb, mode: "add" }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Quantity received/), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: /Add to stock/ }));
    expect(screen.getByText("Must be more than 0")).toBeInTheDocument();
    expect(adjust).not.toHaveBeenCalled();
  });

  it("only offers 'received' to staff", () => {
    permissions = ["inventory:receive"];
    render(
      <AdjustStockDialog
        target={{ product: bulb, mode: "set" }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByRole("heading", { name: "Stock received" })).toBeInTheDocument();
  });
});
