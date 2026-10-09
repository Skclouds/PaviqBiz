import { z } from "zod";

import { customerSchema } from "@/features/customers/schemas";

/** Same contact fields and rules as a customer. */
export const supplierSchema = customerSchema.extend({
  name: z.string().trim().min(2, "Please enter the supplier's name").max(120),
});

export type SupplierFormValues = z.input<typeof supplierSchema>;
export type SupplierFormOutput = z.output<typeof supplierSchema>;

export const emptySupplier: SupplierFormValues = {
  name: "",
  phone: "",
  email: "",
  gstin: "",
  address: "",
  city: "",
  state: "",
  notes: "",
};

export const SUPPLIER_FIELDS = [
  "name",
  "phone",
  "email",
  "gstin",
  "address",
  "city",
  "state",
  "notes",
] as const;
