/** Indian-locale formatting helpers (₹, lakh/crore digit grouping, DD MMM YYYY). Month names
 * follow the app language (Phase 18); digits stay Latin. Money is always formatted the Indian
 * English way (₹1,25,000), which is what Indian businesses expect on screen in every language. */

import { intlLocale } from "@/lib/i18n/store";

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

const compactInrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  notation: "compact",
  maximumFractionDigits: 1,
});

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

/** A cached Intl.DateTimeFormat for the current app language. */
export function dateTimeFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = intlLocale();
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

/** formatINR(125000) → "₹1,25,000" */
export function formatINR(amount: number): string {
  return inrFormatter.format(amount);
}

/** formatINRCompact(1250000) → "₹12.5L" */
export function formatINRCompact(amount: number): string {
  return compactInrFormatter.format(amount);
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2026-10-08" (a calendar date, e.g. a sale date) → local Date. Never shifts by timezone. */
export function parseDateOnly(value: string): Date | null {
  const match = DATE_ONLY.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** Local calendar date → "2026-10-08". */
export function toDateOnly(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayDateOnly(): string {
  return toDateOnly(new Date());
}

export function monthStartDateOnly(date = new Date()): string {
  return toDateOnly(new Date(date.getFullYear(), date.getMonth(), 1));
}

export function daysAgoDateOnly(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return toDateOnly(date);
}

/** Accepts a Date, an ISO timestamp, or a date-only string. Returns "—" for missing/invalid input. */
export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? (parseDateOnly(value) ?? new Date(value)) : value;
  return Number.isNaN(date.getTime())
    ? "—"
    : dateTimeFormat({ day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** "12.5 kg", "-3 pcs". Quantities arrive as decimal strings without trailing zeros. */
export function formatQuantity(value: string | null | undefined, unit?: string): string {
  const n = Number(value ?? 0);
  const text = Number.isFinite(n)
    ? n.toLocaleString("en-IN", { maximumFractionDigits: 3 })
    : String(value);
  return unit ? `${text} ${unit}` : text;
}
