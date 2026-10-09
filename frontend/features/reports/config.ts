import type { Permission } from "@/types/auth";
import type { ReportKind } from "@/types/report";
import { toDateOnly } from "@/utils/format";

export interface ReportDefinition {
  kind: ReportKind;
  label: string;
  description: string;
  /** Grouping options (first is the default); empty = not grouped. */
  groups: { value: string; label: string }[];
  /** Dues are "as of today", not for a date range. */
  usesRange: boolean;
  /** Extra permission needed beyond reports:view (e.g. purchase costs). */
  permission?: Permission;
}

export const REPORTS: ReportDefinition[] = [
  {
    kind: "summary",
    label: "Summary",
    description: "Sales, purchases, gross profit, cash flow, GST and dues at a glance.",
    groups: [],
    usesRange: true,
  },
  {
    kind: "sales",
    label: "Sales",
    description: "Completed sales, with GST.",
    groups: [
      { value: "day", label: "By day" },
      { value: "month", label: "By month" },
      { value: "customer", label: "By customer" },
      { value: "product", label: "By item" },
      { value: "profit", label: "Gross profit by item" },
      { value: "gst_rate", label: "GST summary" },
      { value: "gst_b2b", label: "GSTR-1: B2B invoices" },
      { value: "gst_b2c", label: "GSTR-1: B2C by state" },
      { value: "gst_hsn", label: "GSTR-1: HSN summary" },
    ],
    usesRange: true,
  },
  {
    kind: "payments",
    label: "Payments",
    description: "Money received from customers.",
    groups: [
      { value: "day", label: "By day" },
      { value: "month", label: "By month" },
      { value: "method", label: "By method" },
      { value: "customer", label: "By customer" },
    ],
    usesRange: true,
  },
  {
    kind: "expenses",
    label: "Expenses",
    description: "Money spent, with GST paid on bills.",
    groups: [
      { value: "category", label: "By category" },
      { value: "month", label: "By month" },
      { value: "day", label: "By day" },
      { value: "method", label: "By payment method" },
    ],
    usesRange: true,
  },
  {
    kind: "dues",
    label: "Dues & ageing",
    description: "Who owes what, and how late it is.",
    groups: [],
    usesRange: false,
  },
  {
    kind: "purchases",
    label: "Purchases",
    description: "Supplier bills, with the GST you paid (input tax).",
    groups: [
      { value: "month", label: "By month" },
      { value: "day", label: "By day" },
      { value: "supplier", label: "By supplier" },
      { value: "item", label: "By item" },
      { value: "gst_rate", label: "Input GST by rate" },
      { value: "gst_bills", label: "Bills for GSTR-2B matching" },
    ],
    usesRange: true,
    permission: "purchases:view",
  },
  {
    kind: "payables",
    label: "Payables",
    description: "What you owe each supplier, and how late it is.",
    groups: [],
    usesRange: false,
    permission: "purchases:view",
  },
];

export function reportDefinition(kind: string | null): ReportDefinition {
  return REPORTS.find((r) => r.kind === kind) ?? REPORTS[0];
}

export type RangePreset = "this_month" | "last_month" | "this_quarter" | "this_fy" | "last_fy";

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "this_quarter", label: "This quarter" },
  { value: "this_fy", label: "This financial year" },
  { value: "last_fy", label: "Last financial year" },
];

/** Date range for a preset. Quarters and financial years follow India's April–March year. */
export function presetRange(preset: RangePreset, today = new Date()): { from: string; to: string } {
  const y = today.getFullYear();
  const m = today.getMonth(); // 0 = January
  const fyStart = m >= 3 ? y : y - 1;
  const d = (year: number, month: number, day: number) => toDateOnly(new Date(year, month, day));
  switch (preset) {
    case "this_month":
      return { from: d(y, m, 1), to: toDateOnly(today) };
    case "last_month":
      return { from: d(y, m - 1, 1), to: d(y, m, 0) };
    case "this_quarter": {
      // Q1 = Apr–Jun, Q2 = Jul–Sep, Q3 = Oct–Dec, Q4 = Jan–Mar.
      const quarterStart = m - ((m - 3 + 12) % 3);
      return { from: d(y, quarterStart, 1), to: toDateOnly(today) };
    }
    case "this_fy":
      return { from: d(fyStart, 3, 1), to: toDateOnly(today) };
    case "last_fy":
      return { from: d(fyStart - 1, 3, 1), to: d(fyStart, 2, 31) };
  }
}

/** The preset a range matches, if any (so the select shows "Custom" otherwise). */
export function matchPreset(from: string, to: string, today = new Date()): RangePreset | null {
  return (
    RANGE_PRESETS.find((p) => {
      const range = presetRange(p.value, today);
      return range.from === from && range.to === to;
    })?.value ?? null
  );
}
