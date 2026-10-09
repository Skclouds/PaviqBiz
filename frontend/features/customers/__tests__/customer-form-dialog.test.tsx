import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { CustomerFormDialog } from "@/features/customers/components/customer-form-dialog";
import { ApiError } from "@/services/api-client";
import { customerService } from "@/services/customer-service";
import type { Customer } from "@/types/customer";

const saved: Customer = {
  id: "c1",
  name: "Ravi Kumar",
  phone: "+919876543210",
  email: null,
  gstin: null,
  address: null,
  city: null,
  state: null,
  notes: null,
  archived_at: null,
  is_archived: false,
  created_at: "2026-10-08T00:00:00Z",
  updated_at: "2026-10-08T00:00:00Z",
};

function openDialog(onSaved = vi.fn()) {
  render(<CustomerFormDialog trigger={<Button>Add customer</Button>} onSaved={onSaved} />);
  fireEvent.click(screen.getByRole("button", { name: "Add customer" }));
  return onSaved;
}

function submitWith(name: string, phone: string) {
  fireEvent.change(screen.getByLabelText(/Name/), { target: { value: name } });
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: phone } });
  fireEvent.click(screen.getAllByRole("button", { name: "Add customer" }).at(-1)!);
}

afterEach(() => vi.restoreAllMocks());

describe("CustomerFormDialog", () => {
  it("requires a name and a plausible phone", async () => {
    const create = vi.spyOn(customerService, "create");
    openDialog();

    submitWith("R", "call me");

    expect(await screen.findByText("Please enter the customer's name")).toBeInTheDocument();
    expect(screen.getByText("Enter a valid phone number")).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("creates the customer and reports it", async () => {
    const create = vi.spyOn(customerService, "create").mockResolvedValue(saved);
    const onSaved = openDialog();

    submitWith("Ravi Kumar", "98765 43210");

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Ravi Kumar", phone: "98765 43210" }),
    );
  });

  it("links to the existing customer when the phone is taken", async () => {
    vi.spyOn(customerService, "create").mockRejectedValue(
      new ApiError(409, "CUSTOMER_PHONE_EXISTS", "Ravi Kumar already uses this phone number.", {
        field: "phone",
        customer_id: "c-existing",
      }),
    );
    const onSaved = openDialog();

    submitWith("Someone", "98765 43210");

    expect(
      await screen.findByText("Ravi Kumar already uses this phone number."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /existing customer/ })).toHaveAttribute(
      "href",
      "/customers/c-existing",
    );
    expect(onSaved).not.toHaveBeenCalled();
  });
});
