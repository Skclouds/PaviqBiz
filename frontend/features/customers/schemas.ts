import { z } from "zod";

import { msg } from "@/lib/i18n/messages-in-schemas";

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
// Loose check; the API normalizes the number (e.g. 98765 43210 → +919876543210).
const PHONE = /^\+?[\d\s\-().]{7,20}$/;

const optionalText = (max: number) => z.string().trim().max(max);

export const customerSchema = z.object({
  name: z.string().trim().min(2, msg("errors.customerName")).max(120),
  phone: optionalText(20).refine(
    (v) => v === "" || (PHONE.test(v) && v.replace(/\D/g, "").length >= 7),
    msg("errors.phoneInvalid"),
  ),
  email: z.union([z.literal(""), z.email(msg("errors.emailInvalid"))]),
  gstin: optionalText(15)
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || GSTIN.test(v), msg("errors.gstinInvalid")),
  address: optionalText(500),
  city: optionalText(80),
  state: optionalText(80),
  notes: optionalText(2000),
});

export type CustomerFormValues = z.input<typeof customerSchema>;
export type CustomerFormOutput = z.output<typeof customerSchema>;

export const emptyCustomer: CustomerFormValues = {
  name: "",
  phone: "",
  email: "",
  gstin: "",
  address: "",
  city: "",
  state: "",
  notes: "",
};

export const CUSTOMER_FIELDS = [
  "name",
  "phone",
  "email",
  "gstin",
  "address",
  "city",
  "state",
  "notes",
] as const;
