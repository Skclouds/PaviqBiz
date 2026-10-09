/**
 * Exact money maths for the sale form's live preview, mirroring backend/app/utils/money.py:
 * each line rounded to the paisa (half-up), totals = sum of rounded lines.
 *
 * Everything is integer arithmetic on BigInt (paise, milli-units, basis points), so there are no
 * floating-point surprises like 0.1 + 0.2. The server still recalculates and is the source of truth.
 */

/** Parses "12.5" with at most `places` decimals into a scaled BigInt (12.5, 2 → 1250n). */
export function parseScaled(value: string, places: number): bigint | null {
  const match = /^\s*(\d+)(?:\.(\d*))?\s*$/.exec(value);
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  if (fraction.length > places) return null;
  return BigInt(whole + fraction.padEnd(places, "0"));
}

/** a / b rounded half-up, for non-negative a and positive b. */
function divRound(a: bigint, b: bigint): bigint {
  return (a * 2n + b) / (b * 2n);
}

export interface LineInput {
  quantity: string; // up to 3 decimals
  unitPrice: string; // rupees, up to 2 decimals
  discount: string; // rupees, up to 2 decimals
  taxRate: string; // percent, up to 2 decimals
}

export interface LineAmounts {
  gross: bigint; // paise
  discount: bigint;
  taxable: bigint;
  tax: bigint;
  total: bigint;
}

/** Returns null if any input is invalid or the discount exceeds the line amount. */
export function calculateLine(line: LineInput): LineAmounts | null {
  const qty = parseScaled(line.quantity, 3); // milli-units
  const price = parseScaled(line.unitPrice, 2); // paise
  const discount = parseScaled(line.discount || "0", 2);
  const rate = parseScaled(line.taxRate || "0", 2); // basis points (18% → 1800)
  if (qty === null || price === null || discount === null || rate === null) return null;

  const gross = divRound(qty * price, 1000n);
  if (discount > gross) return null;
  const taxable = gross - discount;
  const tax = divRound(taxable * rate, 10000n);
  return { gross, discount, taxable, tax, total: taxable + tax };
}

export interface Totals {
  subtotal: bigint;
  discount: bigint;
  tax: bigint;
  total: bigint;
}

export function sumLines(lines: (LineAmounts | null)[]): Totals {
  return lines.reduce<Totals>(
    (acc, line) =>
      line
        ? {
            subtotal: acc.subtotal + line.gross,
            discount: acc.discount + line.discount,
            tax: acc.tax + line.tax,
            total: acc.total + line.total,
          }
        : acc,
    { subtotal: 0n, discount: 0n, tax: 0n, total: 0n },
  );
}

/** Paise → "1234.50" (for display helpers that take decimal strings). */
export function paiseToString(paise: bigint): string {
  const sign = paise < 0n ? "-" : "";
  const abs = paise < 0n ? -paise : paise;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

/** API money strings ("1250.00") → number, for display formatting only. */
export function moneyToNumber(value: string | null | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
