import type { PeriodKey } from "@/types/dashboard";
import { moneyToNumber } from "@/utils/money";

export const PERIODS: { key: PeriodKey; label: string; short: string }[] = [
  { key: "today", label: "Today", short: "Today" },
  { key: "week", label: "Last 7 days", short: "7 days" },
  { key: "month", label: "This month", short: "Month" },
  { key: "last_month", label: "Last month", short: "Last month" },
  { key: "year", label: "This financial year", short: "FY" },
];

export const COMPARED_WITH: Record<PeriodKey, string> = {
  today: "yesterday",
  week: "the 7 days before",
  month: "the same days last month",
  last_month: "the month before",
  year: "the same time last year",
};

export function parsePeriod(value: string | null): PeriodKey {
  return PERIODS.some((p) => p.key === value) ? (value as PeriodKey) : "month";
}

/**
 * Percentage change, rounded to a whole number. null when there's nothing to compare with
 * (previous was zero), so the UI says "new" instead of an infinite percentage.
 */
export function percentChange(current: string, previous: string): number | null {
  const now = moneyToNumber(current);
  const before = moneyToNumber(previous);
  if (before === 0) return null;
  return Math.round(((now - before) / Math.abs(before)) * 100);
}

const dayFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const monthFormat = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit" });

/** Trend bucket label: "9 Oct" for days, "Oct 26" for months. Dates are local calendar dates. */
export function bucketLabel(start: string, bucket: "day" | "month"): string {
  const [y, m, d] = start.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return (bucket === "day" ? dayFormat : monthFormat).format(date);
}

/** 0 → 1000, 2340 → 2500, 87000 → 100000: a round axis maximum just above the data. */
export function niceMax(value: number): number {
  if (value <= 0) return 1000;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * magnitude >= value) ?? 10;
  return step * magnitude;
}
