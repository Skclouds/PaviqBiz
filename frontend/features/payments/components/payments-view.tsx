"use client";

import { SearchX, Wallet } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
import { ReceiptButton } from "@/features/payments/components/receipt-button";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from "@/features/sales/constants";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { paymentService, saleService } from "@/services/sale-service";
import type { PaymentMethod } from "@/types/sale";
import {
  daysAgoDateOnly,
  formatDate,
  formatINR,
  monthStartDateOnly,
  todayDateOnly,
} from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const PAGE_SIZE = 20;
const ALL = "__all__";

type Period = "today" | "month" | "30d" | "all";
const PERIODS: Record<Period, { label: string; from: () => string | undefined }> = {
  today: { label: "Today", from: () => todayDateOnly() },
  month: { label: "This month", from: () => monthStartDateOnly() },
  "30d": { label: "Last 30 days", from: () => daysAgoDateOnly(29) },
  all: { label: "All time", from: () => undefined },
};

const inr = (value: string | undefined) =>
  value === undefined ? "—" : formatINR(moneyToNumber(value));

export function PaymentsView() {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [period, setPeriod] = useState<Period>("month");
  const [method, setMethod] = useState<PaymentMethod | undefined>();
  const [page, setPage] = useState(1);
  const dateFrom = PERIODS[period].from();

  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      paymentService.list(
        {
          q: q || undefined,
          method,
          date_from: dateFrom,
          include_voided: true,
          page,
          page_size: PAGE_SIZE,
        },
        signal,
      ),
    [q, method, dateFrom, page],
  );
  const fetchSummary = useCallback(
    (signal: AbortSignal) => paymentService.summary({ date_from: dateFrom }, signal),
    [dateFrom],
  );
  const fetchDues = useCallback((signal: AbortSignal) => saleService.summary({}, signal), []);
  const list = useApiResource(fetchPage);
  const summary = useApiResource(fetchSummary);
  const dues = useApiResource(fetchDues);
  const payments = list.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description="Money received from customers. Record payments from each sale's page."
        actions={
          <Select
            value={period}
            onValueChange={(v) => {
              setPeriod(v as Period);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-36" aria-label="Period">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(PERIODS).map(([value, { label }]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={`Received · ${PERIODS[period].label.toLowerCase()}`}
          value={inr(summary.data?.total)}
          hint={
            summary.data
              ? `${summary.data.count} payment${summary.data.count === 1 ? "" : "s"}`
              : undefined
          }
          tone="success"
        />
        <StatCard label="Still to collect" value={inr(dues.data?.outstanding)} tone="warning" />
        <StatCard
          label="Overdue"
          value={inr(dues.data?.overdue)}
          hint={
            dues.data?.overdue_count
              ? `${dues.data.overdue_count} sale${dues.data.overdue_count === 1 ? "" : "s"} past due date`
              : "Nothing overdue"
          }
          tone="danger"
        />
      </div>

      {summary.data && summary.data.by_method.length > 0 ? (
        <Card className="gap-0 py-4">
          <CardContent className="flex flex-wrap gap-x-8 gap-y-3 px-5">
            {summary.data.by_method.map((row) => (
              <div key={row.method}>
                <p className="text-xs text-muted-foreground">{PAYMENT_METHOD_LABEL[row.method]}</p>
                <p className="font-semibold tabular-nums">{inr(row.total)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Customer, sale number or reference"
          aria-label="Search payments"
          className="sm:max-w-sm sm:flex-1"
        />
        <Select
          value={method ?? ALL}
          onValueChange={(v) => {
            setMethod(v === ALL ? undefined : (v as PaymentMethod));
            setPage(1);
          }}
        >
          <SelectTrigger className="w-44 sm:ml-auto" aria-label="Payment method">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All methods</SelectItem>
            {PAYMENT_METHODS.map((m) => (
              <SelectItem key={m} value={m}>
                {PAYMENT_METHOD_LABEL[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {list.error ? (
        <ErrorState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <div className="grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 rounded-xl" />
          ))}
        </div>
      ) : payments.length === 0 ? (
        q || method ? (
          <EmptyState icon={SearchX} title="No payments match" />
        ) : (
          <EmptyState
            icon={Wallet}
            title={`No payments ${period === "all" ? "yet" : PERIODS[period].label.toLowerCase()}`}
            description="Payments you record against sales appear here."
          />
        )
      ) : (
        <div className={cn("space-y-4", list.loading && "opacity-60")}>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Date</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead className="hidden sm:table-cell">Method</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="w-12 pr-4">
                    <span className="sr-only">Receipt</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((payment) => (
                  <TableRow
                    key={payment.id}
                    className={cn(payment.is_voided && "text-muted-foreground")}
                  >
                    <TableCell className="pl-6">
                      {formatDate(payment.payment_date)}
                      <Link
                        href={`/sales/${payment.sale_id}`}
                        className="block text-xs text-brand-blue hover:underline"
                      >
                        {payment.sale_display_number}
                      </Link>
                    </TableCell>
                    <TableCell className="max-w-48 truncate">
                      {payment.customer?.name ?? "Walk-in"}
                      {payment.reference ? (
                        <p className="truncate text-xs text-muted-foreground">
                          Ref: {payment.reference}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {PAYMENT_METHOD_LABEL[payment.method]}
                      {payment.is_voided ? (
                        <Badge variant="outline" className="ml-2">
                          Voided
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-medium tabular-nums",
                        payment.is_voided && "line-through",
                      )}
                    >
                      {inr(payment.amount)}
                    </TableCell>
                    <TableCell className="pr-4">
                      <ReceiptButton payment={payment} />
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
              itemLabel="payments"
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
