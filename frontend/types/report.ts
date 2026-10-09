/** Mirrors backend/app/schemas/report.py: every report is the same generic table. */

export type ReportKind =
  "summary" | "sales" | "payments" | "expenses" | "dues" | "purchases" | "payables";

export type ColumnType = "text" | "money" | "number" | "quantity" | "date" | "month" | "percent";

export interface ReportColumn {
  key: string;
  label: string;
  type: ColumnType;
  /** False for values that mustn't be added up (e.g. an invoice value repeated per GST rate). */
  summed: boolean;
}

export type Cell = string | number | null;

export interface Report {
  kind: ReportKind;
  title: string;
  date_from: string | null;
  date_to: string | null;
  group_by: string | null;
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  totals: Record<string, Cell> | null;
  notes: string[];
}

export interface ReportQuery {
  date_from?: string;
  date_to?: string;
  group_by?: string;
}
