import type { CustomerListParams, CustomerSort, CustomerStatus } from "@/types/customer";

const STATUSES: readonly CustomerStatus[] = ["active", "archived", "all"];
const SORTS: readonly CustomerSort[] = ["-created_at", "created_at", "name", "-name"];

export const SORT_LABELS: Record<CustomerSort, string> = {
  "-created_at": "Newest first",
  created_at: "Oldest first",
  name: "Name A–Z",
  "-name": "Name Z–A",
};

export const PAGE_SIZE = 20;

/** Reads list state from the URL, ignoring anything invalid (URLs are user input). */
export function parseListParams(
  search: URLSearchParams,
): Required<Pick<CustomerListParams, "status" | "sort" | "page">> &
  Pick<CustomerListParams, "q" | "city"> {
  const status = search.get("status") as CustomerStatus | null;
  const sort = search.get("sort") as CustomerSort | null;
  const page = Number.parseInt(search.get("page") ?? "1", 10);
  return {
    q: search.get("q")?.trim() || undefined,
    city: search.get("city") || undefined,
    status: status && STATUSES.includes(status) ? status : "active",
    sort: sort && SORTS.includes(sort) ? sort : "-created_at",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Writes list state back to a query string, omitting defaults to keep URLs short. */
export function toQueryString(params: CustomerListParams): string {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.city) query.set("city", params.city);
  if (params.status && params.status !== "active") query.set("status", params.status);
  if (params.sort && params.sort !== "-created_at") query.set("sort", params.sort);
  if (params.page && params.page > 1) query.set("page", String(params.page));
  return query.toString();
}
