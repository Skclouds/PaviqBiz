"use client";

import { FileSpreadsheet, Phone, Plus, SearchX, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import { CustomerFormDialog } from "@/features/customers/components/customer-form-dialog";
import {
  PAGE_SIZE,
  SORT_LABELS,
  parseListParams,
  toQueryString,
} from "@/features/customers/list-params";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { customerService } from "@/services/customer-service";
import type { CustomerListParams, CustomerSort, CustomerStatus } from "@/types/customer";
import { formatDate } from "@/utils/format";
import { formatPhone } from "@/utils/phone";

const ALL_CITIES = "__all__";

export function CustomersView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { can } = useSession();
  const { t } = useT();

  const params = useMemo(
    () => parseListParams(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );

  const setParams = useCallback(
    (changes: Partial<CustomerListParams>) => {
      // Any filter change goes back to page 1 unless the page itself is what changed.
      const next = { ...params, page: 1, ...changes };
      const qs = toQueryString(next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  // Typing updates the box immediately; the URL (and the API call) follow 300 ms later.
  const [search, setSearch] = useState(params.q ?? "");
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  // Sync only when the *typed* value settles on something new. Comparing against the URL instead
  // would undo "Clear filters" during the 300 ms before the debounced value catches up.
  const lastSyncedSearch = useRef(params.q ?? "");
  useEffect(() => {
    if (debouncedSearch === lastSyncedSearch.current) return;
    lastSyncedSearch.current = debouncedSearch;
    setParams({ q: debouncedSearch || undefined });
  }, [debouncedSearch, setParams]);

  const fetchPage = useCallback(
    (signal: AbortSignal) => customerService.list({ ...params, page_size: PAGE_SIZE }, signal),
    [params],
  );
  const list = useApiResource(fetchPage);
  const facets = useApiResource(customerService.facets);

  const onCustomerAdded = () => {
    list.reload();
    facets.reload();
  };

  const filtered = Boolean(params.q || params.city);
  const customers = list.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("customers.title")}
        description={
          facets.data
            ? t("customers.activeCount", { count: facets.data.total_active })
            : t("customers.description")
        }
        actions={
          can("customers:create") ? (
            <>
              <Button variant="outline" asChild>
                <Link href="/import?type=customers">
                  <FileSpreadsheet /> {t("imports.button")}
                </Link>
              </Button>
              <CustomerFormDialog
                trigger={
                  <Button>
                    <Plus /> {t("customers.add")}
                  </Button>
                }
                onSaved={onCustomerAdded}
              />
            </>
          ) : null
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder={t("customers.searchPlaceholder")}
          aria-label={t("customers.searchLabel")}
          className="lg:max-w-sm lg:flex-1"
        />
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <Tabs
            value={params.status}
            onValueChange={(status) => setParams({ status: status as CustomerStatus })}
          >
            <TabsList>
              <TabsTrigger value="active">{t("common.active")}</TabsTrigger>
              <TabsTrigger value="archived">
                {t("customers.archivedTab")}
                {facets.data?.total_archived ? (
                  <span className="ml-1 text-muted-foreground">{facets.data.total_archived}</span>
                ) : null}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Select
            value={params.city ?? ALL_CITIES}
            onValueChange={(city) => setParams({ city: city === ALL_CITIES ? undefined : city })}
          >
            <SelectTrigger className="w-40" aria-label={t("customers.cityFilter")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CITIES}>{t("customers.allCities")}</SelectItem>
              {facets.data?.cities.map((city) => (
                <SelectItem key={city} value={city}>
                  {city}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={params.sort}
            onValueChange={(sort) => setParams({ sort: sort as CustomerSort })}
          >
            <SelectTrigger className="w-40" aria-label={t("customers.sortLabel")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(SORT_LABELS) as CustomerSort[]).map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`customers.sorts.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {list.error ? (
        <ErrorState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <ListSkeleton />
      ) : customers.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={SearchX}
            title={t("customers.noMatch")}
            description={t("customers.noMatchHint")}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setParams({ q: undefined, city: undefined });
                }}
              >
                {t("customers.clearFilters")}
              </Button>
            }
          />
        ) : params.status === "archived" ? (
          <EmptyState icon={Users} title={t("customers.noArchived")} />
        ) : (
          <EmptyState
            icon={Users}
            title={t("customers.none")}
            description={t("customers.noneHint")}
          />
        )
      ) : (
        <div className={cn("space-y-4 transition-opacity", list.loading && "opacity-60")}>
          {/* Desktop: table */}
          <Card className="hidden py-0 md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t("customers.table.name")}</TableHead>
                  <TableHead>{t("customers.table.phone")}</TableHead>
                  <TableHead>{t("customers.table.city")}</TableHead>
                  <TableHead className="pr-6 text-right">{t("customers.table.added")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.map((customer) => (
                  <TableRow
                    key={customer.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/customers/${customer.id}`)}
                  >
                    <TableCell className="pl-6">
                      <Link
                        href={`/customers/${customer.id}`}
                        className="font-medium text-brand-navy hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {customer.name}
                      </Link>
                      {customer.is_archived ? (
                        <Badge variant="outline" className="ml-2">
                          {t("common.archived")}
                        </Badge>
                      ) : null}
                      {customer.email ? (
                        <p className="text-xs text-muted-foreground">{customer.email}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatPhone(customer.phone) || "—"}
                    </TableCell>
                    <TableCell>{customer.city ?? "—"}</TableCell>
                    <TableCell className="pr-6 text-right text-muted-foreground">
                      {formatDate(customer.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {/* Mobile: cards */}
          <ul className="grid gap-2 md:hidden">
            {customers.map((customer) => (
              <li key={customer.id}>
                <Link
                  href={`/customers/${customer.id}`}
                  className="block rounded-xl border bg-card p-4 transition-colors active:bg-accent"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-brand-navy">{customer.name}</p>
                    {customer.city ? (
                      <span className="text-xs text-muted-foreground">{customer.city}</span>
                    ) : null}
                  </div>
                  {customer.phone ? (
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
                      <Phone className="size-3.5" aria-hidden /> {formatPhone(customer.phone)}
                    </p>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>

          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={(page) => setParams({ page })}
              itemLabel={t("nav.customers").toLowerCase()}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="grid gap-2" role="status" aria-label="Loading customers">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-14 rounded-xl" />
      ))}
    </div>
  );
}

export function CustomersPageSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-9 w-full max-w-sm" />
      <ListSkeleton />
    </div>
  );
}
