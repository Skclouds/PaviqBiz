import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ReceiptButton } from "@/features/payments/components/receipt-button";
import { invoicePrefixSchema } from "@/features/organization/components/invoice-settings";
import { invoiceDefaults } from "@/features/sales/__tests__/fixtures";
import { InvoiceActions } from "@/features/sales/components/invoice-actions";
import { ApiError } from "@/services/api-client";
import * as documents from "@/services/document-service";
import type { Payment, Sale } from "@/types/sale";
import { GST_STATE_OPTIONS, gstStateCode } from "@/utils/india";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const sale = {
  ...invoiceDefaults,
  id: "s1",
  invoice_number: "S-0012",
  invoice_title: "Tax Invoice",
} as Sale;
const pdf = {
  blob: new Blob(["%PDF"], { type: "application/pdf" }),
  filename: "Invoice-S-0012.pdf",
};

beforeEach(() => {
  vi.restoreAllMocks();
  toast.success.mockClear();
  toast.error.mockClear();
});

describe("InvoiceActions", () => {
  it("downloads the server-generated PDF and confirms only after it arrived", async () => {
    const fetchPdf = vi.spyOn(documents.documentService, "invoice").mockResolvedValue(pdf);
    const save = vi.spyOn(documents, "saveFile").mockImplementation(() => {});
    render(<InvoiceActions sale={sale} />);

    fireEvent.click(screen.getByRole("button", { name: /Download PDF/ }));
    expect(screen.getByRole("button", { name: /Download PDF/ })).toBeDisabled(); // no double clicks
    await waitFor(() => expect(save).toHaveBeenCalledWith(pdf));
    expect(fetchPdf).toHaveBeenCalledWith("s1", "S-0012");
    expect(toast.success).toHaveBeenCalledWith("Tax Invoice S-0012 downloaded");
  });

  it("explains a failure instead of pretending it worked", async () => {
    vi.spyOn(documents.documentService, "invoice").mockRejectedValue(
      new ApiError(
        0,
        "NETWORK_ERROR",
        "Could not reach PaviqBiz. Check your connection and try again.",
      ),
    );
    const save = vi.spyOn(documents, "saveFile");
    render(<InvoiceActions sale={sale} />);
    fireEvent.click(screen.getByRole("button", { name: /Download PDF/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/Check your connection/);
    expect(save).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("only offers Share where the device can share files", () => {
    render(<InvoiceActions sale={sale} />);
    expect(screen.queryByRole("button", { name: /Share/ })).toBeNull(); // jsdom can't share
    expect(screen.getByRole("button", { name: /Print/ })).toBeInTheDocument();
  });
});

describe("ReceiptButton", () => {
  it("downloads the receipt", async () => {
    vi.spyOn(documents.documentService, "receipt").mockResolvedValue(pdf);
    const save = vi.spyOn(documents, "saveFile").mockImplementation(() => {});
    render(
      <ReceiptButton
        payment={{ id: "p1", amount: "500.00", payment_date: "2026-10-09" } as Payment}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Download receipt/ }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("Receipt downloaded");
  });
});

describe("invoice prefix rules (same as the API)", () => {
  it.each(["S-", "INV-", "26-27/", "SHT/"])("accepts %s", (prefix) => {
    expect(invoicePrefixSchema.safeParse(prefix).success).toBe(true);
  });
  it.each(["", "INV1", "TOO-LONG-", "IN V-", "₹-"])("rejects %j", (prefix) => {
    expect(invoicePrefixSchema.safeParse(prefix).success).toBe(false);
  });
});

describe("GST state codes", () => {
  it("maps state names to codes", () => {
    expect(gstStateCode("Maharashtra")).toBe("27");
    expect(gstStateCode(" karnataka ")).toBe("29");
    expect(gstStateCode("Atlantis")).toBeNull();
    expect(GST_STATE_OPTIONS).toHaveLength(36);
    expect(GST_STATE_OPTIONS[0].label).toBe("35 - Andaman and Nicobar Islands");
  });
});
