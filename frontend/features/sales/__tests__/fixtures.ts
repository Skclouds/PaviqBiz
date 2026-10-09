import type { Sale } from "@/types/sale";

/** Invoice/GST fields for Sale test fixtures: an intra-state sale with no invoice checks. */
export const invoiceDefaults: Pick<
  Sale,
  | "invoice_number"
  | "place_of_supply"
  | "place_of_supply_label"
  | "supply_type"
  | "state_tax_name"
  | "cgst_total"
  | "sgst_total"
  | "igst_total"
  | "seller"
  | "buyer"
  | "invoice_title"
  | "invoice_checks"
> = {
  invoice_number: "S-0007",
  place_of_supply: "27",
  place_of_supply_label: "27 - Maharashtra",
  supply_type: "INTRA",
  state_tax_name: "SGST",
  cgst_total: "0.00",
  sgst_total: "0.00",
  igst_total: "0.00",
  seller: {
    name: "Sharma Traders",
    address: null,
    city: "Pune",
    state: "Maharashtra",
    state_code: "27",
    gstin: null,
    phone: null,
    email: null,
  },
  buyer: null,
  invoice_title: "Invoice",
  invoice_checks: [],
};
