import { z } from "zod";

import { todayDateOnly } from "@/utils/format";
import { calculateLine, parseScaled } from "@/utils/money";

const decimal = (places: number, message: string, { allowEmpty = false } = {}) =>
  z
    .string()
    .trim()
    .refine((v) => (allowEmpty && v === "") || parseScaled(v, places) !== null, message);

export const purchaseLineSchema = z
  .object({
    product_id: z.string().nullable(),
    description: z.string().trim().min(1, "Choose or type an item").max(200),
    unit: z.string().trim().max(20),
    quantity: decimal(3, "Up to 3 decimals").refine(
      (v) => (parseScaled(v, 3) ?? 0n) > 0n,
      "Must be more than 0",
    ),
    unit_cost: decimal(2, "Enter the rate from the bill"),
    discount: decimal(2, "Up to 2 decimals", { allowEmpty: true }),
    tax_rate: z.string(),
    hsn_code: z
      .string()
      .trim()
      .refine((v) => v === "" || /^(\d{4}|\d{6}|\d{8})$/.test(v), "HSN/SAC is 4, 6 or 8 digits"),
  })
  .superRefine((line, ctx) => {
    const parsed = [line.quantity, line.unit_cost, line.discount || "0"].every(
      (v, i) => parseScaled(v, i === 0 ? 3 : 2) !== null,
    );
    if (
      parsed &&
      calculateLine({
        quantity: line.quantity,
        unitPrice: line.unit_cost,
        discount: line.discount,
        taxRate: line.tax_rate,
      }) === null
    ) {
      ctx.addIssue({ code: "custom", path: ["discount"], message: "More than the line amount" });
    }
  });

export const purchaseFormSchema = z
  .object({
    supplier: z.object({ id: z.string(), label: z.string() }).nullable(),
    bill_number: z.string().trim().max(30),
    bill_date: z
      .string()
      .min(1, "Pick a date")
      .refine((v) => v <= todayDateOnly(), "Can't be in the future"),
    due_date: z.string(),
    notes: z.string().max(2000),
    items: z.array(purchaseLineSchema).min(1, "Add at least one item"),
    // New bills only. "" = not paid yet.
    payment_method: z.string(),
    payment_amount: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || (parseScaled(v, 2) ?? 0n) > 0n,
        "Enter an amount, or leave empty for the full total",
      ),
    payment_reference: z.string().trim().max(100),
  })
  .refine((v) => v.supplier !== null, { path: ["supplier"], message: "Choose the supplier" })
  .refine((v) => !v.due_date || v.due_date >= v.bill_date, {
    path: ["due_date"],
    message: "Can't be before the bill date",
  });

export type PurchaseFormValues = z.infer<typeof purchaseFormSchema>;
export type PurchaseLineValues = z.infer<typeof purchaseLineSchema>;

export const emptyPurchaseLine: PurchaseLineValues = {
  product_id: null,
  description: "",
  unit: "",
  quantity: "1",
  unit_cost: "",
  discount: "",
  tax_rate: "0",
  hsn_code: "",
};
