import type { AdjustMode } from "@/types/inventory";
import { parseScaled } from "@/utils/money";

/** Signed decimal string -> thousandths. null if not a number with up to 3 decimals. */
function toThousandths(value: string): bigint | null {
  const negative = value.startsWith("-");
  const abs = parseScaled(negative ? value.slice(1) : value, 3);
  if (abs === null) return null;
  return negative ? -abs : abs;
}

function fromThousandths(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const fraction = String(abs % 1000n)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return `${negative ? "-" : ""}${abs / 1000n}${fraction ? `.${fraction}` : ""}`;
}

/**
 * Stock after an adjustment, using the same exact NUMERIC(12,3) arithmetic as the server.
 * null when the quantity isn't a valid number.
 */
export function stockAfter(current: string, mode: AdjustMode, quantity: string): string | null {
  const now = toThousandths(current);
  const qty = parseScaled(quantity, 3);
  if (now === null || qty === null) return null;
  const next = mode === "add" ? now + qty : mode === "remove" ? now - qty : qty;
  return fromThousandths(next);
}

/** True when selling `quantity` would take a tracked product below zero. */
export function exceedsStock(stock: string, quantity: string): boolean {
  const now = toThousandths(stock);
  const qty = parseScaled(quantity, 3);
  return now !== null && qty !== null && qty > now;
}
