import type { PaymentMethod, Product } from "@/lib/types";

/**
 * The sale being put together on the phone. It holds only what the person typed or picked:
 * no totals, no GST. The server works those out (POST /sales/preview, then POST /sales) with the
 * same code, so the app never has its own money rules.
 */
export interface DraftLine {
  key: string;
  product: Pick<Product, "id" | "name" | "unit" | "price" | "tax_rate"> | null;
  description: string; // typed-in lines only
  quantity: string;
  unitPrice: string; // "" = the product's price
  taxRate: string; // typed-in lines only; "" = 0
}

export type PaymentChoice = "none" | "full" | "part";

export interface Draft {
  customer: { id: string; name: string } | null; // null = walk-in
  lines: DraftLine[];
  payment: PaymentChoice;
  paymentAmount: string;
  method: PaymentMethod;
  reference: string;
}

export const emptyDraft = (): Draft => ({
  customer: null,
  lines: [],
  payment: "full",
  paymentAmount: "",
  method: "CASH",
  reference: "",
});

let counter = 0;
const nextKey = () => `line-${++counter}`;

export function productLine(product: DraftLine["product"] & object): DraftLine {
  return { key: nextKey(), product, description: "", quantity: "1", unitPrice: "", taxRate: "" };
}

export function customLine(): DraftLine {
  return { key: nextKey(), product: null, description: "", quantity: "1", unitPrice: "", taxRate: "" };
}

/** Accepts "12", "12.5", "1,250.50" (Indian or Western grouping); returns "1250.50" or null. */
export function cleanNumber(text: string, decimals: number): string | null {
  const value = text.replace(/[₹,\s]/g, "");
  if (!value) return null;
  const pattern = new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
  return pattern.test(value) ? value : null;
}

export type DraftError = { line?: string; field: string; key: string };

/** Checks only what the person must fix before the server can look at it. */
export function validateDraft(draft: Draft): DraftError[] {
  const errors: DraftError[] = [];
  if (draft.lines.length === 0) errors.push({ field: "items", key: "sale.errNoItems" });
  for (const line of draft.lines) {
    if (!line.product && !line.description.trim()) {
      errors.push({ line: line.key, field: "description", key: "sale.errDescription" });
    }
    const qty = cleanNumber(line.quantity, 3);
    if (!qty || Number(qty) === 0) errors.push({ line: line.key, field: "quantity", key: "sale.errQuantity" });
    if (line.unitPrice && !cleanNumber(line.unitPrice, 2)) {
      errors.push({ line: line.key, field: "unitPrice", key: "sale.errPrice" });
    }
    if (!line.product && !line.unitPrice) errors.push({ line: line.key, field: "unitPrice", key: "sale.errPrice" });
    if (!line.product && line.taxRate && !cleanNumber(line.taxRate, 2)) {
      errors.push({ line: line.key, field: "taxRate", key: "sale.errTax" });
    }
  }
  if (draft.payment === "part" && !cleanNumber(draft.paymentAmount, 2)) {
    errors.push({ field: "paymentAmount", key: "sale.errAmount" });
  }
  return errors;
}

/** The request body for POST /sales and POST /sales/preview (the SaleIn schema). */
export function toSaleIn(draft: Draft, { withPayment }: { withPayment: boolean }) {
  return {
    customer_id: draft.customer?.id ?? null,
    items: draft.lines.map((line) => {
      const price = line.unitPrice ? cleanNumber(line.unitPrice, 2) : null;
      return line.product
        ? { product_id: line.product.id, quantity: cleanNumber(line.quantity, 3), ...(price ? { unit_price: price } : {}) }
        : {
            description: line.description.trim(),
            quantity: cleanNumber(line.quantity, 3),
            unit_price: price,
            tax_rate: cleanNumber(line.taxRate, 2) ?? "0",
          };
    }),
    ...(withPayment && draft.payment !== "none"
      ? {
          payment: {
            method: draft.method,
            // "full" sends no amount: the server takes the exact sale total.
            ...(draft.payment === "part" ? { amount: cleanNumber(draft.paymentAmount, 2) } : {}),
            ...(draft.reference.trim() ? { reference: draft.reference.trim() } : {}),
          },
        }
      : {}),
  };
}
