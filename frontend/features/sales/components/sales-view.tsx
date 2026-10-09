"use client";

import { Plus, ReceiptText, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";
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
import { SaleStatusBadge } from "@/features/sales/components/sale-status-badge";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { saleService } from "@/services/sale-service";
import type { SaleListParams } from "@/types/sale";
import { daysAgoDateOnly, formatDate, formatINR, monthStartDateOnly } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const PAGE_SIZE = 20;

type View = "all" | "due" | "overdue" | "paid" | "cancelled";
type Period = "month" | "30d" | "year" | "all";

const PERIODS: Record<Period, { label: string; from: () => string | undefined }> = {
  month: { label: "This month", from: () => monthStartDateOnly() },
  "30d": { label: "Last 30 days", from: () => daysAgoDateOnly(29) },
  year: { label: "This year", from: () => `${new Date().getFullYear()}-01-01` },
  all: { label: "All time", from: () => undefined },
};

function viewParams(view: View): Pick<SaleListParams, "status" | "payment"> {
  switch (view) {
    case "due":
      return { status: "completed", payment: "due" };
    case "overdue":
      return { status: "completed", payment: "overdue" };
    case "paid":
      return { status: "completed", payment: "paid" };
    case "cancelled":
      return { status: "cancelled" };
    default:
      return { status: "completed" };
  }
}

const VIEWS: readonly View[] = ["all", "due", "overdue", "paid", "cancelled"];

/** Reads ?view=due (e.g. the dashboard's "Who owes you" link). Keyed, so following such a link
 * also resets a sales page that Next.js kept alive in the background. */
export function SalesPageContent() {
  const requested = useSearchParams().get("view");
  const view = VIEWS.find((v) => v === requested) ?? "all";
  return <SalesView key={view} initialView={view} />;
}

export function SalesView({ initialView = "all" }: { initialView?: View }) {
  const router = useRouter();
  const { can } = useSession();
  const { t } = useT();
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [view, setView] = useState<View>(initialView);
  const [period, setPeriod] = useState<Period>("month");
  const [page, setPage] = useState(1);
  const dateFrom = PERIODS[period].from();

  // What's owed is owed regardless of when it was sold: Due/Overdue ignore the period.
  const owedView = view === "due" || view === "overdue";
  const listDateFrom = owedView ? undefined : dateFrom;
  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      saleService.list(
        {
          q: q || undefined,
          ...viewParams(view),
          date_from: listDateFrom,
          page,
          page_size: PAGE_SIZE,
        },
        signal,
      ),
    [q, view, listDateFrom, page],
  );
  const fetchTotals = useCallback(
    (signal: AbortSignal) => saleService.summary({ date_from: dateFrom }, signal),
    [dateFrom],
  );
  const list = useApiResource(fetchPage);
  const totals = useApiResource(fetchTotals);
  const sales = list.data?.data ?? [];

  const reset =
    <T,>(setter: (v: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("sales.title")}
        description={t("sales.description")}
        actions={
          can("sales:create") ? (
            <Button asChild>
              <Link href="/sales/new">
                <Plus /> {t("sales.newSale")}
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t("sales.salesIn", { period: t(`sales.periods.${period}`).toLowerCase() })}
          value={totals.data ? formatINR(moneyToNumber(totals.data.total_sales)) : "—"}
          hint={totals.data ? t("dashboard.salesCount", { count: totals.data.count }) : undefined}
        />
        <StatCard
          label={t("sales.stillToCollect")}
          value={totals.data ? formatINR(moneyToNumber(totals.data.outstanding)) : "—"}
          hint={
            totals.data && moneyToNumber(totals.data.overdue)
              ? `${formatINR(moneyToNumber(totals.data.overdue))} · ${t("status.overdue")}`
              : undefined
          }
          tone="warning"
        />
        <StatCard
          label={t("sales.gstCharged")}
          value={totals.data ? formatINR(moneyToNumber(totals.data.total_tax)) : "—"}
        />
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBox
          value={search}
          onChange={reset(setSearch)}
          placeholder={t("sales.searchPlaceholder")}
          aria-label={t("common.search")}
          className="lg:max-w-sm lg:flex-1"
        />
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <Tabs value={view} onValueChange={(v) => reset(setView)(v as View)}>
            <TabsList>
              <TabsTrigger value="all">{t("sales.tabs.all")}</TabsTrigger>
              <TabsTrigger value="due">{t("sales.tabs.due")}</TabsTrigger>
              <TabsTrigger value="overdue">{t("sales.tabs.overdue")}</TabsTrigger>
              <TabsTrigger value="paid">{t("sales.tabs.paid")}</TabsTrigger>
              <TabsTrigger value="cancelled">{t("sales.tabs.cancelled")}</TabsTrigger>
            </TabsList>
          </Tabs>
          {owedView ? <span className="text-sm text-muted-foreground">All dates</span> : null}
          <Select value={period} onValueChange={(v) => reset(setPeriod)(v as Period)}>
            <SelectTrigger className={cn("w-36", owedView && "hidden")} aria-label="Period">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(PERIODS) as Period[]).map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`sales.periods.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {list.error ? (
        <ErrorState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <div className="grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : sales.length === 0 ? (
        q || view !== "all" ? (
          <EmptyState
            icon={SearchX}
            title={t("sales.noMatch")}
            description={t("sales.noMatchHint")}
          />
        ) : (
          <EmptyState
            icon={ReceiptText}
            title={
              period === "all"
                ? t("sales.none")
                : t("sales.noneIn", { period: t(`sales.periods.${period}`).toLowerCase() })
            }
            description={t("sales.noneHint")}
            action={
              can("sales:create") ? (
                <Button asChild>
                  <Link href="/sales/new">
                    <Plus /> {t("sales.newSale")}
                  </Link>
                </Button>
              ) : undefined
            }
          />
        )
      ) : (
        <div className={cn("space-y-4", list.loading && "opacity-60")}>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">{t("sales.table.sale")}</TableHead>
                  <TableHead>{t("sales.table.customer")}</TableHead>
                  <TableHead className="hidden md:table-cell">{t("sales.table.status")}</TableHead>
                  <TableHead className="text-right">{t("sales.table.total")}</TableHead>
                  <TableHead className="hidden pr-6 text-right sm:table-cell">
                    {t("sales.table.due")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.map((sale) => (
                  <TableRow
                    key={sale.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/sales/${sale.id}`)}
                  >
                    <TableCell className="pl-6">
                      <Link
                        href={`/sales/${sale.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-brand-navy hover:underline"
                      >
                        {sale.display_number}
                      </Link>
                      <p className="text-xs text-muted-foreground">{formatDate(sale.sale_date)}</p>
                    </TableCell>
                    <TableCell className="max-w-48 truncate">
                      {sale.customer?.name ?? (
                        <span className="text-muted-foreground">{t("common.walkIn")}</span>
                      )}
                      <SaleStatusBadge
                        status={sale.status}
                        paymentStatus={sale.payment_status}
                        overdue={sale.is_overdue}
                        className="mt-1 flex w-fit md:hidden"
                      />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <SaleStatusBadge
                        status={sale.status}
                        paymentStatus={sale.payment_status}
                        overdue={sale.is_overdue}
                      />
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatINR(moneyToNumber(sale.total))}
                    </TableCell>
                    <TableCell className="hidden pr-6 text-right tabular-nums sm:table-cell">
                      {moneyToNumber(sale.balance_due) ? (
                        formatINR(moneyToNumber(sale.balance_due))
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              itemLabel={t("nav.sales").toLowerCase()}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
