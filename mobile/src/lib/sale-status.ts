import { formatINR } from "@/lib/format";
import type { TFunction } from "@/lib/i18n";
import type { SaleSummary } from "@/lib/types";

/** "Paid", "₹500.00 due", "Overdue · ₹500.00 due" or "Cancelled" (from the server's fields). */
export function saleState(sale: SaleSummary, t: TFunction): string {
  if (sale.status === "CANCELLED") return t("sales.cancelled");
  if (sale.payment_status === "PAID") return t("payStatus.PAID");
  const due = t("sales.due", { amount: formatINR(sale.balance_due) });
  return sale.is_overdue ? `${t("sales.overdue")} · ${due}` : due;
}
