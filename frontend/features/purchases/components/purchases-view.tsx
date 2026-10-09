"use client";

import { AlertTriangle, IndianRupee, Plus, SearchX, Warehouse } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { SaleStatusBadge } from "@/features/sales/components/sale-status-badge";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { purchaseService } from "@/services/purchase-service";
import type { PurchaseListParams } from "@/types/purchase";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const PAGE_SIZE = 20;
const inr = (value: string) => formatINR(moneyToNumber(value));

type View = "all" | "due" | "overdue" | "cancelled";
const VIEW_PARAMS: Record<View, Pick<PurchaseListParams, "status" | "payment">> = {
  all: { status: "completed" },
  due: { status: "completed", payment: "due" },
  overdue: { status: "completed", payment: "overdue" },
  cancelled: { status: "cancelled" },
};

export function PurchasesView() {
  const router = useRouter();
  const { can } = useSession();
  const [view, setView] = useState<View>("all");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);

  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      purchaseService.list(
        { ...VIEW_PARAMS[view], q: q || undefined, page, page_size: PAGE_SIZE },
        signal,
      ),
    [view, q, page],
  );
  const list = useApiResource(fetchPage);
  const totals = useApiResource(
    useCallback((signal: AbortSignal) => purchaseService.summary({}, signal), []),
  );
  const bills = list.data?.data ?? [];

  if (!can("purchases:view")) {
    return <EmptyState title="Purchases are only visible to the business owner" />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchases"
        description="Supplier bills: stock coming in, GST paid and what you owe."
        actions={
          can("purchases:manage") ? (
            <Button asChild>
              <Link href="/purchases/new">
                <Plus /> Record a bill
              </Link>
            </Button>
          ) : null
        }
      />

      {totals.data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <StatCard
            label="You owe suppliers"
            value={inr(totals.data.balance_due)}
            icon={IndianRupee}
            tone={moneyToNumber(totals.data.balance_due) ? "warning" : "default"}
          />
          <StatCard
            label="Overdue"
            value={inr(totals.data.overdue)}
            icon={AlertTriangle}
            tone={totals.data.overdue_count ? "danger" : "default"}
            hint={
              totals.data.overdue_count
                ? `${totals.data.overdue_count} bill${totals.data.overdue_count === 1 ? "" : "s"} past the pay-by date`
                : undefined
            }
          />
        </div>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBox
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search P-number, bill no. or supplier"
          aria-label="Search purchases"
          className="lg:max-w-sm lg:flex-1"
        />
        <Tabs
          value={view}
          onValueChange={(next) => {
            setView(next as View);
            setPage(1);
          }}
          className="lg:ml-auto"
        >
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="due">To pay</TabsTrigger>
            <TabsTrigger value="overdue">Overdue</TabsTrigger>
            <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {list.error ? (
        <ErrorState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <div className="grid gap-2" role="status" aria-label="Loading purchases">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : bills.length === 0 ? (
        q ? (
          <EmptyState icon={SearchX} title="No bills match" description="Try another search." />
        ) : view === "all" ? (
          <EmptyState
            icon={Warehouse}
            title="No purchase bills yet"
            description="Record stock you buy for resale here, not as an expense. Each bill brings stock in, updates your cost prices (so reports can show gross profit) and records the GST you paid."
          />
        ) : (
          <EmptyState icon={Warehouse} title="Nothing here" />
        )
      ) : (
        <div className={cn("space-y-4 transition-opacity", list.loading && "opacity-60")}>
          <Card className="hidden py-0 md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Bill</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="pr-6 text-right">To pay</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bills.map((bill) => (
                  <TableRow
                    key={bill.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/purchases/${bill.id}`)}
                  >
                    <TableCell className="pl-6">
                      <Link
                        href={`/purchases/${bill.id}`}
                        className="font-medium text-brand-navy hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {bill.display_number}
                      </Link>
                      {bill.bill_number ? (
                        <p className="text-xs text-muted-foreground">Bill {bill.bill_number}</p>
                      ) : null}
                    </TableCell>
                    <TableCell>{bill.supplier.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(bill.bill_date)}
                    </TableCell>
                    <TableCell>
                      <SaleStatusBadge
                        status={bill.status}
                        paymentStatus={bill.payment_status}
                        overdue={bill.is_overdue}
                      />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{inr(bill.total)}</TableCell>
                    <TableCell className="pr-6 text-right font-medium tabular-nums">
                      {moneyToNumber(bill.balance_due) ? inr(bill.balance_due) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <ul className="grid gap-2 md:hidden">
            {bills.map((bill) => (
              <li key={bill.id}>
                <Link
                  href={`/purchases/${bill.id}`}
                  className="block rounded-xl border bg-card p-4 transition-colors active:bg-accent"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-brand-navy">{bill.supplier.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {bill.display_number} · {formatDate(bill.bill_date)}
                      </p>
                    </div>
                    <span className="font-medium tabular-nums">{inr(bill.total)}</span>
                  </div>
                  <SaleStatusBadge
                    className="mt-2"
                    status={bill.status}
                    paymentStatus={bill.payment_status}
                    overdue={bill.is_overdue}
                  />
                </Link>
              </li>
            ))}
          </ul>

          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              itemLabel="bills"
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
