"use client";

import { Plus, SearchX, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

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
import { SupplierFormDialog } from "@/features/suppliers/components/supplier-form-dialog";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { supplierService } from "@/services/purchase-service";
import type { SupplierSort } from "@/types/purchase";
import { formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";
import { formatPhone } from "@/utils/phone";

const PAGE_SIZE = 20;
type View = "active" | "owing" | "archived";

const SORT_LABELS: Record<SupplierSort, string> = {
  name: "Name A–Z",
  "-name": "Name Z–A",
  "-balance": "Most owed",
  "-created_at": "Newest first",
};

export function SuppliersView() {
  const router = useRouter();
  const { can } = useSession();
  const [view, setView] = useState<View>("active");
  const [sort, setSort] = useState<SupplierSort>("name");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);

  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      supplierService.list(
        {
          q: q || undefined,
          status: view === "archived" ? "archived" : "active",
          owing: view === "owing" || undefined,
          sort,
          page,
          page_size: PAGE_SIZE,
        },
        signal,
      ),
    [q, view, sort, page],
  );
  const list = useApiResource(fetchPage);
  const suppliers = list.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Suppliers"
        description="The businesses you buy stock and services from."
        actions={
          can("suppliers:manage") ? (
            <SupplierFormDialog
              trigger={
                <Button>
                  <Plus /> Add supplier
                </Button>
              }
              onSaved={(supplier) => router.push(`/suppliers/${supplier.id}`)}
            />
          ) : null
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBox
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search name, phone, email or GSTIN"
          aria-label="Search suppliers"
          className="lg:max-w-sm lg:flex-1"
        />
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <Tabs
            value={view}
            onValueChange={(next) => {
              setView(next as View);
              setPage(1);
            }}
          >
            <TabsList>
              <TabsTrigger value="active">Active</TabsTrigger>
              <TabsTrigger value="owing">You owe</TabsTrigger>
              <TabsTrigger value="archived">Archived</TabsTrigger>
            </TabsList>
          </Tabs>
          <Select value={sort} onValueChange={(next) => setSort(next as SupplierSort)}>
            <SelectTrigger className="w-40" aria-label="Sort suppliers">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(SORT_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {list.error ? (
        <ErrorState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <SuppliersSkeleton />
      ) : suppliers.length === 0 ? (
        q ? (
          <EmptyState
            icon={SearchX}
            title="No suppliers match"
            description="Try a different name, number or GSTIN."
          />
        ) : view === "owing" ? (
          <EmptyState icon={Truck} title="You don't owe any supplier" />
        ) : view === "archived" ? (
          <EmptyState icon={Truck} title="No archived suppliers" />
        ) : (
          <EmptyState
            icon={Truck}
            title="No suppliers yet"
            description="Add the businesses you buy from, then record their bills under Purchases to bring stock in and track what you owe."
          />
        )
      ) : (
        <div className={cn("space-y-4 transition-opacity", list.loading && "opacity-60")}>
          <Card className="hidden py-0 md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Name</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>GSTIN</TableHead>
                  <TableHead className="pr-6 text-right">You owe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {suppliers.map((supplier) => (
                  <TableRow
                    key={supplier.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/suppliers/${supplier.id}`)}
                  >
                    <TableCell className="pl-6">
                      <Link
                        href={`/suppliers/${supplier.id}`}
                        className="font-medium text-brand-navy hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {supplier.name}
                      </Link>
                      {supplier.is_archived ? (
                        <Badge variant="outline" className="ml-2">
                          Archived
                        </Badge>
                      ) : null}
                      {supplier.city ? (
                        <p className="text-xs text-muted-foreground">{supplier.city}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatPhone(supplier.phone) || "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{supplier.gstin ?? "—"}</TableCell>
                    <TableCell className="pr-6 text-right font-medium tabular-nums">
                      {moneyToNumber(supplier.balance_due)
                        ? formatINR(moneyToNumber(supplier.balance_due))
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <ul className="grid gap-2 md:hidden">
            {suppliers.map((supplier) => (
              <li key={supplier.id}>
                <Link
                  href={`/suppliers/${supplier.id}`}
                  className="block rounded-xl border bg-card p-4 transition-colors active:bg-accent"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-brand-navy">{supplier.name}</p>
                    {moneyToNumber(supplier.balance_due) ? (
                      <span className="text-sm font-medium tabular-nums">
                        {formatINR(moneyToNumber(supplier.balance_due))}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[formatPhone(supplier.phone), supplier.city].filter(Boolean).join(" · ") ||
                      "No contact details"}
                  </p>
                </Link>
              </li>
            ))}
          </ul>

          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              itemLabel="suppliers"
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

export function SuppliersSkeleton() {
  return (
    <div className="grid gap-2" role="status" aria-label="Loading suppliers">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-14 rounded-xl" />
      ))}
    </div>
  );
}
