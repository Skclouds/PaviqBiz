import { z } from "zod";

import { msg } from "@/lib/i18n/messages-in-schemas";
import { calculateLine, parseScaled } from "@/utils/money";

const decimal = (places: number, message: string, { allowEmpty = false } = {}) =>
  z
    .string()
    .trim()
    .refine((v) => (allowEmpty && v === "") || parseScaled(v, places) !== null, message);

export const saleLineSchema = z
  .object({
    product_id: z.string().nullable(),
    description: z.string().trim().min(1, msg("errors.itemRequired")).max(200),
    unit: z.string().trim().max(20),
    quantity: decimal(3, msg("errors.quantityDecimals")).refine(
      (v) => (parseScaled(v, 3) ?? 0n) > 0n,
      msg("errors.quantityPositive"),
    ),
    unit_price: decimal(2, msg("errors.priceRequired")),
    discount: decimal(2, msg("errors.moneyDecimals"), { allowEmpty: true }),
    tax_rate: z.string(),
    hsn_code: z
      .string()
      .trim()
      .refine((v) => v === "" || /^(\d{4}|\d{6}|\d{8})$/.test(v), msg("errors.hsnInvalid")),
  })
  .superRefine((line, ctx) => {
    const parsed = [line.quantity, line.unit_price, line.discount || "0"].every(
      (v, i) => parseScaled(v, i === 0 ? 3 : 2) !== null,
    );
    if (
      parsed &&
      calculateLine({
        quantity: line.quantity,
        unitPrice: line.unit_price,
        discount: line.discount,
        taxRate: line.tax_rate,
      }) === null
    ) {
      ctx.addIssue({ code: "custom", path: ["discount"], message: msg("errors.discountTooBig") });
    }
  });

export const saleFormSchema = z
  .object({
    customer: z.object({ id: z.string(), label: z.string() }).nullable(),
    sale_date: z.string().min(1, msg("errors.dateRequired")),
    due_date: z.string(),
    // "" = automatic (customer's GSTIN/state, else your business state).
    place_of_supply: z.string(),
    notes: z.string().max(2000),
    items: z.array(saleLineSchema).min(1, msg("errors.itemsRequired")),
    // New sales only. "" = not paid yet; otherwise the method used at the counter.
    payment_method: z.string(),
    // "" = the full total.
    payment_amount: z
      .string()
      .trim()
      .refine((v) => v === "" || (parseScaled(v, 2) ?? 0n) > 0n, msg("errors.paymentAmount")),
    payment_reference: z.string().trim().max(100),
  })
  .refine((v) => !v.due_date || v.due_date >= v.sale_date, {
    path: ["due_date"],
    message: msg("errors.dueBeforeSale"),
  });

export type SaleFormValues = z.infer<typeof saleFormSchema>;
export type SaleLineValues = z.infer<typeof saleLineSchema>;

export const emptyLine: SaleLineValues = {
  product_id: null,
  description: "",
  unit: "",
  quantity: "1",
  unit_price: "",
  discount: "",
  tax_rate: "0",
  hsn_code: "",
};
