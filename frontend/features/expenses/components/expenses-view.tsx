"use client";

import { Info, Pencil, Plus, ReceiptText, SearchX, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useSession } from "@/features/auth/session-provider";
import { CategoryBreakdown } from "@/features/expenses/components/category-breakdown";
import { ExpenseFormDialog } from "@/features/expenses/components/expense-form-dialog";
import { ManageCategoriesDialog } from "@/features/expenses/components/manage-categories-dialog";
import { PAYMENT_METHOD_LABEL } from "@/features/sales/constants";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { expenseService } from "@/services/expense-service";
import type { Expense } from "@/types/expense";
import {
  daysAgoDateOnly,
  formatDate,
  formatINR,
  monthStartDateOnly,
  toDateOnly,
} from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const PAGE_SIZE = 20;
const ALL = "__all__";

type Period = "month" | "lastMonth" | "30d" | "year" | "all";

function lastMonthRange(): { from: string; to: string } {
  const now = new Date();
  return {
    from: toDateOnly(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
    to: toDateOnly(new Date(now.getFullYear(), now.getMonth(), 0)), // day 0 = last day of previous month
  };
}

const PERIODS: Record<Period, { label: string; range: () => { from?: string; to?: string } }> = {
  month: { label: "This month", range: () => ({ from: monthStartDateOnly() }) },
  lastMonth: { label: "Last month", range: lastMonthRange },
  "30d": { label: "Last 30 days", range: () => ({ from: daysAgoDateOnly(29) }) },
  year: { label: "This year", range: () => ({ from: `${new Date().getFullYear()}-01-01` }) },
  all: { label: "All time", range: () => ({}) },
};

const inr = (value: string | undefined) =>
  value === undefined ? "—" : formatINR(moneyToNumber(value));

export function ExpensesView() {
  const { can } = useSession();
  const canManage = can("expenses:manage");
  const seesAll = can("expenses:view_all");

  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [period, setPeriod] = useState<Period>("month");
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const { from, to } = PERIODS[period].range();

  const fetchCategories = useCallback(
    (signal: AbortSignal) => expenseService.categories(signal, true),
    [],
  );
  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      expenseService.list(
        {
          q: q || undefined,
          category_id: categoryId,
          date_from: from,
          date_to: to,
          page,
          page_size: PAGE_SIZE,
        },
        signal,
      ),
    [q, categoryId, from, to, page],
  );
  const fetchSummary = useCallback(
    (signal: AbortSignal) => expenseService.summary({ date_from: from, date_to: to }, signal),
    [from, to],
  );
  const categories = useApiResource(fetchCategories);
  const list = useApiResource(fetchPage);
  const summary = useApiResource(fetchSummary);
  const expenses = list.data?.data ?? [];

  const refresh = () => {
    list.reload();
    summary.reload();
  };
  const change =
    <T,>(setter: (v: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  const remove = async (expense: Expense) => {
    try {
      await expenseService.remove(expense.id);
      toast.success("Expense deleted");
      refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not delete the expense.");
    }
  };

  const addButton = (
    <ExpenseFormDialog
      categories={categories.data ?? []}
      onSaved={refresh}
      trigger={
        <Button disabled={!categories.data}>
          <Plus /> Add expense
        </Button>
      }
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        description="Where the money goes: rent, salaries, bills and purchases."
        actions={
          <>
            {canManage ? (
              <ManageCategoriesDialog
                onChanged={() => {
                  categories.reload();
                  refresh();
                }}
              />
            ) : null}
            {addButton}
          </>
        }
      />

      {!seesAll ? (
        <p className="flex items-center gap-2 rounded-lg bg-brand-tint px-3 py-2 text-sm text-brand-navy">
          <Info className="size-4 shrink-0" aria-hidden />
          You see the expenses you recorded. The owner sees all business expenses.
        </p>
      ) : null}

      <div className="flex justify-end">
        <Select value={period} onValueChange={(v) => change(setPeriod)(v as Period)}>
          <SelectTrigger className="w-40" aria-label="Period">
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
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={`Spent · ${PERIODS[period].label.toLowerCase()}`}
          value={inr(summary.data?.total)}
          hint={
            summary.data
              ? `${summary.data.count} expense${summary.data.count === 1 ? "" : "s"}`
              : undefined
          }
          tone="danger"
        />
        <StatCard
          label="Biggest category"
          value={summary.data?.by_category[0]?.name ?? "—"}
          hint={summary.data?.by_category[0] ? inr(summary.data.by_category[0].total) : undefined}
        />
        <StatCard
          label="GST paid on expenses"
          value={inr(summary.data?.gst_total)}
          hint="As entered from bills"
        />
      </div>

      {summary.data && summary.data.by_category.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-brand-navy">Spending by category</CardTitle>
          </CardHeader>
          <CardContent>
            <CategoryBreakdown
              summary={summary.data}
              selectedId={categoryId}
              onSelect={change(setCategoryId)}
            />
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchBox
          value={search}
          onChange={change(setSearch)}
          placeholder="Paid to, notes or bill no."
          aria-label="Search expenses"
          className="sm:max-w-sm sm:flex-1"
        />
        <Select
          value={categoryId ?? ALL}
          onValueChange={(v) => change(setCategoryId)(v === ALL ? undefined : v)}
        >
          <SelectTrigger className="w-52 sm:ml-auto" aria-label="Category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All categories</SelectItem>
            {(categories.data ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
                {c.is_archived ? " (archived)" : ""}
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
      ) : expenses.length === 0 ? (
        q || categoryId ? (
          <EmptyState icon={SearchX} title="No expenses match" />
        ) : (
          <EmptyState
            icon={ReceiptText}
            title={`No expenses ${period === "all" ? "yet" : PERIODS[period].label.toLowerCase()}`}
            description="Record rent, salaries, bills and purchases to see where your money goes."
            action={addButton}
          />
        )
      ) : (
        <div className={cn("space-y-4", list.loading && "opacity-60")}>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="hidden md:table-cell">Paid to</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {canManage ? <TableHead className="w-20 pr-6" /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((expense) => (
                  <TableRow key={expense.id}>
                    <TableCell className="pl-6 whitespace-nowrap">
                      {formatDate(expense.expense_date)}
                    </TableCell>
                    <TableCell className="max-w-48">
                      <p className="truncate">{expense.category.name}</p>
                      <p className="truncate text-xs text-muted-foreground md:hidden">
                        {expense.payee ?? PAYMENT_METHOD_LABEL[expense.payment_method]}
                      </p>
                    </TableCell>
                    <TableCell className="hidden max-w-56 md:table-cell">
                      <p className="truncate">{expense.payee ?? "—"}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {PAYMENT_METHOD_LABEL[expense.payment_method]}
                        {expense.reference ? ` · ${expense.reference}` : ""}
                        {expense.notes ? ` · ${expense.notes}` : ""}
                      </p>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {inr(expense.amount)}
                    </TableCell>
                    {canManage ? (
                      <TableCell className="pr-6">
                        <div className="flex justify-end">
                          <ExpenseFormDialog
                            expense={expense}
                            categories={categories.data ?? []}
                            onSaved={refresh}
                            trigger={
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Edit expense of ${inr(expense.amount)}`}
                              >
                                <Pencil />
                              </Button>
                            }
                          />
                          <ConfirmDialog
                            trigger={
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Delete expense of ${inr(expense.amount)}`}
                              >
                                <Trash2 />
                              </Button>
                            }
                            title="Delete this expense?"
                            description={`${inr(expense.amount)} for ${expense.category.name} on ${formatDate(expense.expense_date)}. It stops counting in your totals; the deletion is kept in the activity log.`}
                            confirmLabel="Delete"
                            destructive
                            onConfirm={() => remove(expense)}
                          />
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              itemLabel="expenses"
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
