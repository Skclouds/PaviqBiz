"use client";

import { Building2, IndianRupee, Timer, TriangleAlert, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { STATUS_CLASS, STATUS_LABEL } from "@/features/admin/labels";
import { rupees } from "@/features/billing/plan-info";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { adminService } from "@/services/admin-service";
import type { BusinessFilter } from "@/types/admin";
import { formatDate } from "@/utils/format";

const FILTERS: { value: BusinessFilter; label: string }[] = [
  { value: "", label: "All" },
  { value: "TRIALING", label: "Trial" },
  { value: "ACTIVE", label: "Active" },
  { value: "PAST_DUE", label: "Past due" },
  { value: "SUSPENDED", label: "Suspended" },
];

export function BusinessesView() {
  const overview = useApiResource(adminService.overview);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<BusinessFilter>("");
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search.trim(), 300);
  const fetchRows = useCallback(
    (signal: AbortSignal) => adminService.businesses({ search: debounced, status, page }, signal),
    [debounced, status, page],
  );
  const rows = useApiResource(fetchRows);
  const o = overview.data;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-brand-navy">Businesses</h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {o ? (
          <>
            <StatCard label="Businesses" value={String(o.businesses)} icon={Building2} />
            <StatCard label="On a trial" value={String(o.trialing)} icon={Timer} />
            <StatCard label="Paying" value={String(o.paying)} icon={Users} tone="success" />
            <StatCard
              label="Past due"
              value={String(o.past_due)}
              icon={TriangleAlert}
              tone="warning"
            />
            <StatCard
              label="Received this month"
              value={rupees(o.revenue_this_month)}
              icon={IndianRupee}
              hint="Including GST"
            />
          </>
        ) : overview.error ? (
          <ErrorState className="col-span-full" onRetry={overview.reload} />
        ) : (
          Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-24" />)
        )}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search by business, owner email or GSTIN"
          className="sm:max-w-sm"
          aria-label="Search businesses"
        />
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={status === f.value}
              onClick={() => {
                setStatus(f.value);
                setPage(1);
              }}
              className={cn(
                "rounded-full px-3 py-1 text-sm",
                status === f.value ? "bg-brand-navy text-white" : "border hover:bg-muted",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {rows.error ? (
        <ErrorState onRetry={rows.reload} />
      ) : !rows.data ? (
        <Skeleton className="h-64" />
      ) : rows.data.data.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No businesses match"
          description="Try another search or filter."
        />
      ) : (
        <Card>
          <CardContent className="divide-y p-0">
            {rows.data.data.map((b) => (
              <Link
                key={b.id}
                href={`/admin/businesses/${b.id}`}
                prefetch={false}
                className="flex flex-col gap-1 px-4 py-3 text-sm hover:bg-muted/50 sm:flex-row sm:items-center sm:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-brand-navy">{b.name}</p>
                  <p className="truncate text-muted-foreground">
                    {b.owner_email ?? "No owner"} · {b.members} member
                    {b.members === 1 ? "" : "s"}
                    {b.city ? ` · ${b.city}` : ""} · joined {formatDate(b.created_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{b.plan_name}</Badge>
                  <Badge className={STATUS_CLASS[b.status]}>{STATUS_LABEL[b.status]}</Badge>
                  {b.suspended ? <Badge variant="destructive">Suspended</Badge> : null}
                  <span className="text-xs text-muted-foreground">
                    {b.status === "TRIALING"
                      ? `trial to ${formatDate(b.trial_ends_at)}`
                      : b.current_period_end
                        ? `paid to ${formatDate(b.current_period_end)}`
                        : ""}
                  </span>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
      {rows.data && rows.data.pagination.total_pages > 1 ? (
        <PaginationControls
          pagination={rows.data.pagination}
          onPageChange={setPage}
          itemLabel="businesses"
        />
      ) : null}
    </div>
  );
}
