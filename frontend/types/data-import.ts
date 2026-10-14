/** Mirrors backend/app/schemas/data_import.py (Phase 21). */

export type ImportKind = "CUSTOMERS" | "PRODUCTS";
export type ImportPath = "customers" | "products";
export type ImportRowStatus = "ready" | "duplicate" | "error";

export interface ImportRowError {
  field: string;
  message: string;
}

export interface ImportRow {
  row: number;
  status: ImportRowStatus;
  values: Record<string, string>;
  errors: ImportRowError[];
  note: string | null;
}

export interface ImportPreview {
  id: string;
  kind: ImportKind;
  status: "PREVIEWED" | "COMMITTED";
  filename: string;
  total_rows: number;
  ready_rows: number;
  duplicate_rows: number;
  error_rows: number;
  columns: { header: string; field: string | null }[];
  previously_imported_at: string | null;
  expires_at: string;
  rows: ImportRow[];
}

export interface ImportResult {
  id: string;
  kind: ImportKind;
  created_count: number;
  skipped_duplicates: number;
  skipped_errors: number;
  committed_at: string | null;
}

export interface ImportHistoryEntry {
  id: string;
  kind: ImportKind;
  status: "PREVIEWED" | "COMMITTED";
  filename: string;
  total_rows: number;
  ready_rows: number;
  duplicate_rows: number;
  error_rows: number;
  created_count: number | null;
  created_at: string;
  committed_at: string | null;
}
