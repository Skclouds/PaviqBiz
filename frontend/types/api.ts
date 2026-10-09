/** Response envelopes returned by the PaviqBiz API (see docs/API.md). */

export interface ApiSuccess<T> {
  data: T;
  message?: string | null;
}

export interface PaginationMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface Paginated<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorBody {
  error: ApiErrorPayload;
}

export interface FieldError {
  field: string;
  message: string;
}
