import { cleanNumber, type PaymentChoice } from "@/lib/sale-draft";
import type { PaymentMethod, Product } from "@/lib/types";

/**
 * A supplier's bill being entered on the phone: only what's typed or picked. The server works
 * out GST and totals (POST /purchases/preview, then POST /purchases) and moves the stock.
 */
export interface PurchaseDraftLine {
  key: string;
  product: Pick<Product, "id" | "name" | "tax_rate"> | null;
  description: string; // typed-in lines only
  quantity: string;
  unitCost: string; // rate per unit before GST, as on the supplier's bill (always required)
  taxRate: string; // "" = the product's rate (or 0 for a typed-in line)
}

export interface PurchaseDraft {
  supplier: { id: string; name: string } | null;
  billNumber: string;
  lines: PurchaseDraftLine[];
  payment: PaymentChoice;
  paymentAmount: string;
  method: PaymentMethod;
  reference: string;
}

export const emptyPurchaseDraft = (): PurchaseDraft => ({
  supplier: null,
  billNumber: "",
  lines: [],
  payment: "none",
  paymentAmount: "",
  method: "BANK_TRANSFER",
  reference: "",
});

let counter = 0;
export function purchaseLine(product: PurchaseDraftLine["product"]): PurchaseDraftLine {
  return { key: `pline-${++counter}`, product, description: "", quantity: "1", unitCost: "", taxRate: "" };
}

export type PurchaseDraftError = { line?: string; field: string; key: string };

export function validatePurchase(draft: PurchaseDraft): PurchaseDraftError[] {
  const errors: PurchaseDraftError[] = [];
  if (!draft.supplier) errors.push({ field: "supplier", key: "purchase.errSupplier" });
  if (draft.lines.length === 0) errors.push({ field: "items", key: "sale.errNoItems" });
  for (const line of draft.lines) {
    if (!line.product && !line.description.trim()) {
      errors.push({ line: line.key, field: "description", key: "sale.errDescription" });
    }
    const qty = cleanNumber(line.quantity, 3);
    if (!qty || Number(qty) === 0) errors.push({ line: line.key, field: "quantity", key: "sale.errQuantity" });
    if (!cleanNumber(line.unitCost, 2)) errors.push({ line: line.key, field: "unitCost", key: "sale.errPrice" });
    if (line.taxRate && !cleanNumber(line.taxRate, 2)) errors.push({ line: line.key, field: "taxRate", key: "sale.errTax" });
  }
  if (draft.payment === "part" && !cleanNumber(draft.paymentAmount, 2)) {
    errors.push({ field: "paymentAmount", key: "sale.errAmount" });
  }
  return errors;
}

/** The PurchaseIn request body. */
export function toPurchaseIn(draft: PurchaseDraft, { withPayment }: { withPayment: boolean }) {
  return {
    supplier_id: draft.supplier?.id ?? null,
    ...(draft.billNumber.trim() ? { bill_number: draft.billNumber.trim() } : {}),
    items: draft.lines.map((line) => ({
      ...(line.product ? { product_id: line.product.id } : { description: line.description.trim() }),
      quantity: cleanNumber(line.quantity, 3),
      unit_cost: cleanNumber(line.unitCost, 2),
      ...(line.taxRate ? { tax_rate: cleanNumber(line.taxRate, 2) } : line.product ? {} : { tax_rate: "0" }),
    })),
    ...(withPayment && draft.payment !== "none"
      ? {
          payment: {
            method: draft.method,
            ...(draft.payment === "part" ? { amount: cleanNumber(draft.paymentAmount, 2) } : {}),
            ...(draft.reference.trim() ? { reference: draft.reference.trim() } : {}),
          },
        }
      : {}),
  };
}
