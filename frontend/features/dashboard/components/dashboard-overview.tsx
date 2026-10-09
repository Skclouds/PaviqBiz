"use client";

import {
  AlertTriangle,
  IndianRupee,
  Plus,
  ReceiptText,
  Scale,
  ShoppingCart,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import {
  MoneyInCard,
  MoneyOutCard,
  PayablesCard,
  TopDuesCard,
  TopProductsCard,
} from "@/features/dashboard/components/breakdowns";
import { MetricCard } from "@/features/dashboard/components/metric-card";
import { TrendChart } from "@/features/dashboard/components/trend-chart";
import { PERIODS, parsePeriod, percentChange } from "@/features/dashboard/metrics";
import { LowStockBanner } from "@/features/inventory/components/low-stock-banner";
import { SaleStatusBadge } from "@/features/sales/components/sale-status-badge";
import { DashboardTasks } from "@/features/tasks/components/dashboard-tasks";
import { useApiResource } from "@/hooks/use-api-resource";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { dashboardService } from "@/services/dashboard-service";
import { saleService } from "@/services/sale-service";
import type { PeriodKey } from "@/types/dashboard";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const inr = (value: string | undefined) =>
  value === undefined ? undefined : formatINR(moneyToNumber(value));

/** Live numbers from every module for the chosen period (kept in the URL: ?period=week). */
export function DashboardOverview() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const period = parsePeriod(searchParams.get("period"));
  const { session, organization, can } = useSession();
  const { t } = useT();
  const firstName = session.user.full_name.split(" ")[0];

  const fetchDashboard = useCallback(
    (signal: AbortSignal) => dashboardService.get(period, signal),
    [period],
  );
  const dashboard = useApiResource(fetchDashboard);
  const data = dashboard.data;
  // Keep the previous period's numbers on screen (dimmed) while the next one loads.
  const stale = dashboard.loading && data !== undefined && data.period.key !== period;
  const compared = t(`dashboard.comparedWith.${period}`);

  const setPeriod = (next: PeriodKey) =>
    router.replace(next === "month" ? pathname : `${pathname}?period=${next}`, { scroll: false });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("dashboard.greeting", { name: firstName })}
        description={t("dashboard.subtitle", { business: organization.name })}
        actions={
          can("sales:create") ? (
            <Button asChild>
              <Link href="/sales/new">
                <Plus /> {t("dashboard.newSale")}
              </Link>
            </Button>
          ) : null
        }
      />

      {data?.inventory ? <LowStockBanner summary={data.inventory} /> : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={period} onValueChange={(value) => setPeriod(value as PeriodKey)}>
          <TabsList className="max-w-full overflow-x-auto">
            {PERIODS.map((p) => (
              <TabsTrigger key={p.key} value={p.key}>
                <span className="sm:hidden">{t(`dashboard.periodsShort.${p.key}`)}</span>
                <span className="hidden sm:inline">{t(`dashboard.periods.${p.key}`)}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {data ? (
          <p className="text-xs text-muted-foreground">
            {data.period.date_from === data.period.date_to
              ? formatDate(data.period.date_from)
              : `${formatDate(data.period.date_from)} – ${formatDate(data.period.date_to)}`}
          </p>
        ) : null}
      </div>

      {dashboard.error ? (
        <ErrorState onRetry={dashboard.reload} />
      ) : (
        <div className={cn("space-y-6 transition-opacity", stale && "opacity-60")}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {!data || data.sales ? (
              <MetricCard
                label={t("dashboard.sales")}
                value={inr(data?.sales?.total)}
                icon={ShoppingCart}
                change={
                  data?.sales
                    ? percentChange(data.sales.total, data.sales.previous_total)
                    : undefined
                }
                comparedWith={compared}
                hint={
                  data?.sales
                    ? `${t("dashboard.salesCount", { count: data.sales.count })}${data.sales.count ? ` · ${t("dashboard.average", { amount: inr(data.sales.average) ?? "" })}` : ""}`
                    : undefined
                }
              />
            ) : null}
            {!data || data.payments ? (
              <MetricCard
                label={t("dashboard.moneyReceived")}
                value={inr(data?.payments?.received)}
                icon={IndianRupee}
                tone="success"
                change={
                  data?.payments
                    ? percentChange(data.payments.received, data.payments.previous_received)
                    : undefined
                }
                comparedWith={compared}
                hint={
                  data?.payments
                    ? t("dashboard.paymentsCount", { count: data.payments.count })
                    : undefined
                }
              />
            ) : null}
            {data?.expenses ? (
              <MetricCard
                label={t("dashboard.expenses")}
                value={inr(data.expenses.total)}
                icon={ReceiptText}
                change={percentChange(data.expenses.total, data.expenses.previous_total)}
                higherIsBetter={false}
                comparedWith={compared}
                hint={t("dashboard.expensesCount", { count: data.expenses.count })}
              />
            ) : null}
            {data?.cash_flow ? (
              <MetricCard
                label={t("dashboard.netCashFlow")}
                value={inr(data.cash_flow.net)}
                icon={Scale}
                tone={moneyToNumber(data.cash_flow.net) < 0 ? "danger" : "success"}
                hint={t(
                  data.cash_flow.paid_to_suppliers === null
                    ? "dashboard.cashFlowHint"
                    : "dashboard.cashFlowHintSuppliers",
                  { amount: inr(data.cash_flow.previous_net) ?? "" },
                )}
              />
            ) : null}
            {!data || data.dues ? (
              <MetricCard
                label={t("dashboard.pendingDues")}
                value={inr(data?.dues?.outstanding)}
                icon={AlertTriangle}
                tone="warning"
                hint={
                  data?.dues
                    ? moneyToNumber(data.dues.overdue)
                      ? t("dashboard.overdueOn", {
                          amount: inr(data.dues.overdue) ?? "",
                          count: data.dues.overdue_count,
                        })
                      : t("dashboard.nothingOverdue")
                    : undefined
                }
              />
            ) : null}
            {data?.customers ? (
              <MetricCard
                label={t("dashboard.customers")}
                value={String(data.customers.total_active)}
                icon={Users}
                hint={t("dashboard.newInPeriod", { count: data.customers.new_in_period })}
              />
            ) : null}
          </div>

          {!data || data.trend.some((p) => p.sales !== null || p.received !== null) ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-brand-navy">{t("dashboard.trend")}</CardTitle>
                <CardDescription>
                  {data?.period.bucket === "month" ? t("dashboard.byMonth") : t("dashboard.byDay")}
                  {period === "today" ? t("dashboard.last7Days") : ""}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data ? (
                  <TrendChart points={data.trend} bucket={data.period.bucket} />
                ) : (
                  <Skeleton className="h-56" />
                )}
              </CardContent>
            </Card>
          ) : null}

          {data ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {data.top_products ? <TopProductsCard products={data.top_products} /> : null}
              {data.dues ? <TopDuesCard dues={data.dues} /> : null}
              {data.payables ? <PayablesCard payables={data.payables} /> : null}
              {data.payments && data.expenses ? (
                <>
                  <MoneyInCard payments={data.payments} />
                  <MoneyOutCard expenses={data.expenses} />
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {can("sales:view") ? <RecentSales /> : null}
        <DashboardTasks />
      </div>
    </div>
  );
}

function RecentSales() {
  const fetchRecent = useCallback(
    (signal: AbortSignal) => saleService.list({ status: "all", page_size: 5 }, signal),
    [],
  );
  const recent = useApiResource(fetchRecent);
  const { t } = useT();

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-brand-navy">{t("dashboard.recentSales")}</CardTitle>
        <Button asChild variant="link" size="sm" className="px-0">
          <Link href="/sales">{t("common.viewAll")}</Link>
        </Button>
      </CardHeader>
      <CardContent>
        {!recent.data ? (
          <Skeleton className="h-24" />
        ) : recent.data.data.length === 0 ? (
          <EmptyState
            icon={ShoppingCart}
            title={t("dashboard.noSales")}
            description={t("dashboard.noSalesHint")}
          />
        ) : (
          <ul className="divide-y">
            {recent.data.data.map((sale) => (
              <li key={sale.id}>
                <Link
                  href={`/sales/${sale.id}`}
                  className="flex items-center justify-between gap-3 py-2.5 hover:bg-accent/50"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {sale.customer?.name ?? t("common.walkIn")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {sale.display_number} · {formatDate(sale.sale_date)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <SaleStatusBadge
                      status={sale.status}
                      paymentStatus={sale.payment_status}
                      overdue={sale.is_overdue}
                      className="hidden sm:inline-flex"
                    />
                    <span className="font-medium tabular-nums">{inr(sale.total)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-64" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}
