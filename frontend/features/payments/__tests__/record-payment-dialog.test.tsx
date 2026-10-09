import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RecordPaymentDialog } from "@/features/payments/components/record-payment-dialog";
import { saleService } from "@/services/sale-service";
import type { Sale } from "@/types/sale";
import { todayDateOnly } from "@/utils/format";

const sale = {
  id: "s1",
  display_number: "S-0007",
  sale_date: "2026-01-01",
  status: "COMPLETED",
  balance_due: "1000.00",
  payments: [],
} as unknown as Sale;

afterEach(() => vi.restoreAllMocks());

function open() {
  render(<RecordPaymentDialog sale={sale} onRecorded={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Record payment/ }));
}

describe("RecordPaymentDialog", () => {
  it("pre-fills the balance and today's date", () => {
    open();
    expect(screen.getByLabelText(/Amount/)).toHaveValue("1000.00");
    expect(screen.getByLabelText(/Date received/)).toHaveValue(todayDateOnly());
  });

  it("refuses more than the balance due", async () => {
    const record = vi.spyOn(saleService, "recordPayment");
    open();
    fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: "1000.01" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Record payment" }).at(-1)!);
    expect(await screen.findByText(/more than the balance due/)).toBeInTheDocument();
    expect(record).not.toHaveBeenCalled();
  });

  it("records a part payment", async () => {
    const record = vi
      .spyOn(saleService, "recordPayment")
      .mockResolvedValue({ ...sale, payment_status: "PARTIAL", balance_due: "600.00" });
    open();
    fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: "400" } });
    fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "CHQ-1" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Record payment" }).at(-1)!);
    await waitFor(() =>
      expect(record).toHaveBeenCalledWith("s1", {
        amount: "400",
        payment_date: todayDateOnly(),
        method: "CASH",
        reference: "CHQ-1",
        notes: "",
      }),
    );
  });
});
