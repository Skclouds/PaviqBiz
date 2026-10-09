import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SupplierFormDialog } from "@/features/suppliers/components/supplier-form-dialog";
import { ApiError } from "@/services/api-client";
import { supplierService } from "@/services/purchase-service";
import type { Supplier } from "@/types/purchase";

afterEach(() => vi.restoreAllMocks());

const saved: Supplier = {
  id: "s1",
  name: "Gupta Wholesale",
  phone: null,
  email: null,
  gstin: "27AAPFU0939F1ZV",
  address: null,
  city: null,
  state: null,
  notes: null,
  archived_at: null,
  is_archived: false,
  balance_due: "0.00",
  created_at: "2026-10-08T10:00:00Z",
  updated_at: "2026-10-08T10:00:00Z",
};

function open() {
  const onSaved = vi.fn();
  render(<SupplierFormDialog trigger={<button>Add supplier</button>} onSaved={onSaved} />);
  fireEvent.click(screen.getByRole("button", { name: "Add supplier" }));
  return onSaved;
}

describe("SupplierFormDialog", () => {
  it("normalises the GSTIN and saves", async () => {
    const create = vi.spyOn(supplierService, "create").mockResolvedValue(saved);
    const onSaved = open();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Gupta Wholesale" } });
    fireEvent.change(screen.getByLabelText("GSTIN"), { target: { value: "27aapfu0939f1zv" } });
    fireEvent.click(screen.getByRole("button", { name: "Add supplier", hidden: false }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][0]).toMatchObject({
      name: "Gupta Wholesale",
      gstin: "27AAPFU0939F1ZV",
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
  });

  it("links to the supplier that already has the GSTIN", async () => {
    vi.spyOn(supplierService, "create").mockRejectedValue(
      new ApiError(409, "SUPPLIER_GSTIN_EXISTS", "Gupta Wholesale already has this GSTIN.", {
        field: "gstin",
        supplier_id: "s1",
      }),
    );
    open();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Gupta Again" } });
    fireEvent.change(screen.getByLabelText("GSTIN"), { target: { value: "27AAPFU0939F1ZV" } });
    fireEvent.click(screen.getByRole("button", { name: "Add supplier" }));
    expect(await screen.findByText("Gupta Wholesale already has this GSTIN.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open the existing supplier/ })).toHaveAttribute(
      "href",
      "/suppliers/s1",
    );
  });
});
