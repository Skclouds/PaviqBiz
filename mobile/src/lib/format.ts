/**
 * Indian formatting without floating point: the API sends money as decimal strings ("125000.5"),
 * and they're only re-grouped here (₹1,25,000.50). No arithmetic happens on the device.
 */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${last3}`;
}

export function formatINR(amount: string | null | undefined): string {
  const raw = (amount ?? "0").trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return `₹${raw}`;
  const [, sign, whole, fraction = ""] = match;
  const paise = (fraction + "00").slice(0, 2);
  const integer = whole.replace(/^0+(?=\d)/, "");
  return `${sign ? "−" : ""}₹${groupIndian(integer)}.${paise}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-13" (a business date, already in Asia/Kolkata from the API) → "13 Oct 2026". */
export function formatBusinessDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const [, year, month, day] = match;
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
}

/**
 * Today's date in India (Asia/Kolkata, UTC+05:30 all year; India has no daylight saving), as
 * "YYYY-MM-DD". Used only to fill date filters and quick choices; the server keeps the books.
 */
export function indiaToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** Adds whole days to a "YYYY-MM-DD" date (calendar arithmetic, no time zones involved). */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function monthStart(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}
