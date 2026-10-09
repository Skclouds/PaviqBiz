import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PurchaseForm } from "@/features/purchases/components/purchase-form";
import { ApiError } from "@/services/api-client";
import { purchaseService } from "@/services/purchase-service";
import type { Purchase } from "@/types/purchase";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, back: vi.fn() }) }));

const purchase: Purchase = {
  id: "p1",
  number: 3,
  display_number: "P-0003",
  bill_number: "GW/117",
  supplier: { id: "s1", name: "Gupta Wholesale", gstin: "27AAPFU0939F1ZV" },
  bill_date: "2026-10-08",
  due_date: "2026-11-07",
  status: "COMPLETED",
  payment_status: "UNPAID",
  is_overdue: false,
  subtotal: "1040.00",
  discount_total: "50.00",
  tax_total: "178.20",
  total: "1168.20",
  amount_paid: "0.00",
  balance_due: "1168.20",
  item_count: 2,
  created_at: "2026-10-08T10:00:00Z",
  supply_type: "INTRA",
  supplier_gstin: "27AAPFU0939F1ZV",
  supplier_state_code: "27",
  cgst_total: "89.10",
  sgst_total: "89.10",
  igst_total: "0.00",
  notes: null,
  cancelled_at: null,
  cancel_reason: null,
  payments: [],
  items: [
    {
      id: "i1",
      product_id: "prod1",
      description: "LED Bulb",
      unit: "pcs",
      hsn_code: "8539",
      quantity: "10",
      unit_cost: "100.00",
      discount: "50.00",
      tax_rate: "18.00",
      taxable_amount: "950.00",
      tax_amount: "171.00",
      cgst_amount: "85.50",
      sgst_amount: "85.50",
      igst_amount: "0.00",
      total: "1121.00",
    },
    {
      id: "i2",
      product_id: null,
      description: "Packing charges",
      unit: null,
      hsn_code: null,
      quantity: "1",
      unit_cost: "40.00",
      discount: "0.00",
      tax_rate: "18.00",
      taxable_amount: "40.00",
      tax_amount: "7.20",
      cgst_amount: "3.60",
      sgst_amount: "3.60",
      igst_amount: "0.00",
      total: "47.20",
    },
  ],
};

afterEach(() => vi.restoreAllMocks());

function totalsCard() {
  return screen.getByText("Bill total").closest("[data-slot=card]") as HTMLElement;
}

describe("PurchaseForm", () => {
  it("shows the same totals as the server and recalculates", () => {
    render(<PurchaseForm purchase={purchase} />);
    const totals = within(totalsCard());
    expect(totals.getByText("₹1,040")).toBeInTheDocument();
    expect(totals.getByText("− ₹50")).toBeInTheDocument();
    expect(totals.getByText("₹178.2")).toBeInTheDocument();
    expect(totals.getByText("₹1,168.2")).toBeInTheDocument();

    fireEvent.change(screen.getAllByLabelText(/^Qty/)[0], { target: { value: "5" } });
    // 500 − 50 = 450 + 18% = 531, + 47.20 packing
    expect(within(totalsCard()).getByText("₹578.2")).toBeInTheDocument();
  });

  it("sends the bill exactly as entered", async () => {
    const replace = vi.spyOn(purchaseService, "replace").mockResolvedValue(purchase);
    render(<PurchaseForm purchase={purchase} />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace).toHaveBeenCalledWith("p1", {
      supplier_id: "s1",
      bill_number: "GW/117",
      bill_date: "2026-10-08",
      due_date: "2026-11-07",
      notes: "",
      items: [
        {
          product_id: "prod1",
          description: "LED Bulb",
          unit: "pcs",
          quantity: "10",
          unit_cost: "100.00",
          discount: "50.00",
          tax_rate: "18",
          hsn_code: "8539",
        },
        {
          product_id: null,
          description: "Packing charges",
          unit: "",
          quantity: "1",
          unit_cost: "40.00",
          discount: "0",
          tax_rate: "18",
        },
      ],
      payment: null,
    });
    expect(push).toHaveBeenCalledWith("/purchases/p1");
  });

  it("shows a duplicate supplier bill on the bill number field", async () => {
    vi.spyOn(purchaseService, "replace").mockRejectedValue(
      new ApiError(
        409,
        "PURCHASE_BILL_EXISTS",
        "Bill GW/117 from Gupta Wholesale is already recorded as P-0001.",
      ),
    );
    render(<PurchaseForm purchase={purchase} />);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/already recorded as P-0001/)).toBeInTheDocument();
    expect(screen.getByLabelText("Supplier's bill no.")).toHaveAttribute("aria-invalid", "true");
  });

  it("needs a supplier for a new bill", async () => {
    const create = vi.spyOn(purchaseService, "create");
    render(<PurchaseForm />);
    fireEvent.click(screen.getByRole("button", { name: "Save bill" }));
    expect(await screen.findByText("Choose the supplier")).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });
});
