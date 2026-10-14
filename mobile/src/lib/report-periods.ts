import { addDays, indiaToday, monthStart } from "@/lib/format";

export type PeriodKey = "month" | "last_month" | "week" | "fy" | "last_fy";

/**
 * Report date ranges in India time. The financial year runs April to March, so in October 2026
 * "this FY" is 1 Apr 2026 – today and "last FY" is 1 Apr 2025 – 31 Mar 2026.
 */
export function periodRange(key: PeriodKey, today: string = indiaToday()): { date_from: string; date_to: string } {
  const year = Number(today.slice(0, 4));
  const fyStartYear = Number(today.slice(5, 7)) >= 4 ? year : year - 1;
  switch (key) {
    case "month":
      return { date_from: monthStart(today), date_to: today };
    case "last_month": {
      const lastDay = addDays(monthStart(today), -1);
      return { date_from: monthStart(lastDay), date_to: lastDay };
    }
    case "week":
      return { date_from: addDays(today, -6), date_to: today };
    case "fy":
      return { date_from: `${fyStartYear}-04-01`, date_to: today };
    case "last_fy":
      return { date_from: `${fyStartYear - 1}-04-01`, date_to: `${fyStartYear}-03-31` };
  }
}
