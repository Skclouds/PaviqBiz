"use client";

import { Plus, ReceiptText } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth/session-provider";
import { SaleStatusBadge } from "@/features/sales/components/sale-status-badge";
import { useApiResource } from "@/hooks/use-api-resource";
import { saleService } from "@/services/sale-service";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const RECENT = 10;

export function CustomerSalesPanel({
  customerId,
  archived,
}: {
  customerId: string;
  archived: boolean;
}) {
  const { can } = useSession();
  const fetchSales = useCallback(
    (signal: AbortSignal) =>
      saleService.list({ customer_id: customerId, status: "all", page_size: RECENT }, signal),
    [customerId],
  );
  const fetchTotals = useCallback(
    (signal: AbortSignal) => saleService.summary({ customer_id: customerId }, signal),
    [customerId],
  );
  const sales = useApiResource(fetchSales);
  const totals = useApiResource(fetchTotals);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-brand-navy">Sales &amp; dues</CardTitle>
        {can("sales:create") && !archived ? (
          <Button asChild size="sm">
            <Link href={`/sales/new?customer=${customerId}`}>
              <Plus /> New sale
            </Link>
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-4">
        {totals.data ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-brand-tint p-3">
              <p className="text-xs text-muted-foreground">Total billed</p>
              <p className="text-lg font-semibold text-brand-navy tabular-nums">
                {formatINR(moneyToNumber(totals.data.total_sales))}
              </p>
              <p className="text-xs text-muted-foreground">
                {totals.data.count} sale{totals.data.count === 1 ? "" : "s"}
              </p>
            </div>
            <div className="rounded-lg bg-warning/10 p-3">
              <p className="text-xs text-muted-foreground">Balance due</p>
              <p className="text-lg font-semibold tabular-nums">
                {formatINR(moneyToNumber(totals.data.outstanding))}
              </p>
              {moneyToNumber(totals.data.overdue) ? (
                <p className="text-xs font-medium text-destructive">
                  {formatINR(moneyToNumber(totals.data.overdue))} overdue
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {sales.error ? (
          <ErrorState onRetry={sales.reload} />
        ) : !sales.data ? (
          <Skeleton className="h-20" />
        ) : sales.data.data.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title="No sales yet"
            description="Sales to this customer will appear here."
          />
        ) : (
          <ul className="divide-y">
            {sales.data.data.map((sale) => (
              <li key={sale.id}>
                <Link
                  href={`/sales/${sale.id}`}
                  className="flex items-center justify-between gap-3 py-2.5 hover:bg-accent/50"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-brand-navy">{sale.display_number}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(sale.sale_date)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <SaleStatusBadge
                      status={sale.status}
                      paymentStatus={sale.payment_status}
                      overdue={sale.is_overdue}
                    />
                    <span className="w-24 text-right font-medium tabular-nums">
                      {formatINR(moneyToNumber(sale.total))}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {sales.data && sales.data.pagination.total > RECENT ? (
          <p className="text-xs text-muted-foreground">
            Showing the latest {RECENT} of {sales.data.pagination.total} sales.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
