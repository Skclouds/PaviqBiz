import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SaleForm } from "@/features/sales/components/sale-form";
import { saleService } from "@/services/sale-service";
import { invoiceDefaults } from "@/features/sales/__tests__/fixtures";
import type { Sale } from "@/types/sale";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, back: vi.fn() }) }));

const sale: Sale = {
  ...invoiceDefaults,
  id: "s1",
  number: 7,
  display_number: "S-0007",
  customer: { id: "c1", name: "Sharma Traders", phone: null },
  sale_date: "2026-10-08",
  due_date: null,
  status: "COMPLETED",
  payment_status: "UNPAID",
  is_overdue: false,
  subtotal: "1250.00",
  discount_total: "100.00",
  tax_total: "198.00",
  total: "1348.00",
  amount_paid: "0.00",
  balance_due: "1348.00",
  item_count: 2,
  notes: null,
  cancelled_at: null,
  cancel_reason: null,
  created_at: "2026-10-08T10:00:00Z",
  payments: [],
  items: [
    {
      id: "i1",
      product_id: "p1",
      description: "LED Bulb",
      unit: "pcs",
      quantity: "10",
      unit_price: "120.00",
      discount: "100.00",
      tax_rate: "18.00",
      taxable_amount: "1100.00",
      cgst_amount: "0.00",
      sgst_amount: "0.00",
      igst_amount: "0.00",
      hsn_code: "8539",
      tax_amount: "198.00",
      total: "1298.00",
    },
    {
      id: "i2",
      product_id: null,
      description: "Delivery",
      unit: null,
      quantity: "1",
      unit_price: "50.00",
      discount: "0.00",
      tax_rate: "0.00",
      taxable_amount: "50.00",
      cgst_amount: "0.00",
      sgst_amount: "0.00",
      igst_amount: "0.00",
      hsn_code: null,
      tax_amount: "0.00",
      total: "50.00",
    },
  ],
};

afterEach(() => vi.restoreAllMocks());

function totalsCard() {
  return screen.getByText("Total").closest("[data-slot=card]") as HTMLElement;
}

describe("SaleForm (editing)", () => {
  it("shows the same totals as the server", () => {
    render(<SaleForm sale={sale} />);
    const totals = within(totalsCard());
    expect(totals.getByText("₹1,250")).toBeInTheDocument(); // subtotal
    expect(totals.getByText("− ₹100")).toBeInTheDocument();
    expect(totals.getByText("₹198")).toBeInTheDocument();
    expect(totals.getByText("₹1,348")).toBeInTheDocument();
  });

  it("recalculates live as quantities change", () => {
    render(<SaleForm sale={sale} />);
    fireEvent.change(screen.getAllByLabelText(/^Qty/)[0], { target: { value: "5" } });
    // 5 × 120 = 600 − 100 = 500 + 18% = 590, + 50 delivery = 640
    expect(within(totalsCard()).getByText("₹640")).toBeInTheDocument();
  });

  it("flags a discount larger than the line", async () => {
    render(<SaleForm sale={sale} />);
    fireEvent.change(screen.getAllByLabelText(/^Discount/)[1], { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("More than the line amount")).toBeInTheDocument();
  });

  it("sends exactly what is on screen", async () => {
    const replace = vi.spyOn(saleService, "replace").mockResolvedValue(sale);
    render(<SaleForm sale={sale} />);

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace).toHaveBeenCalledWith("s1", {
      customer_id: "c1",
      sale_date: "2026-10-08",
      due_date: null,
      place_of_supply: "27", // kept from the saved sale
      notes: "",
      items: [
        {
          product_id: "p1",
          description: "LED Bulb",
          unit: "pcs",
          quantity: "10",
          unit_price: "120.00",
          discount: "100.00",
          tax_rate: "18",
          hsn_code: "8539",
        },
        {
          product_id: null,
          description: "Delivery",
          unit: "",
          quantity: "1",
          unit_price: "50.00",
          discount: "0",
          tax_rate: "0",
        },
      ],
      payment: null, // editing never sends a counter payment
    });
    expect(push).toHaveBeenCalledWith("/sales/s1");
  });
});
