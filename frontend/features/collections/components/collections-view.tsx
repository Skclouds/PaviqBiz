"use client";

import {
  AlertTriangle,
  BellRing,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  HandCoins,
  NotebookPen,
  SearchX,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import {
  FollowUpDialog,
  PromiseDialog,
  ReminderDialog,
} from "@/features/collections/components/collection-dialogs";
import { OutcomeBadge } from "@/features/collections/components/customer-collections-card";
import { FOLLOW_UP_KIND_LABEL } from "@/features/collections/constants";
import { formatActivityTime } from "@/features/activity/describe";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { collectionService } from "@/services/collection-service";
import type { CollectionListParams, CollectionRow, CollectionView } from "@/types/collection";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";
import { formatPhone } from "@/utils/phone";

const PAGE_SIZE = 20;
const inr = (value: string) => formatINR(moneyToNumber(value));
type Sort = NonNullable<CollectionListParams["sort"]>;

const SORT_LABELS: Record<Sort, string> = {
  "-overdue": "Most overdue",
  "-outstanding": "Most owed",
  "-days_late": "Longest late",
  name: "Name A–Z",
};

const EMPTY: Record<CollectionView, { title: string; description?: string }> = {
  all: {
    title: "Nobody owes you anything",
    description:
      "Customers with unpaid sales show up here, so you can remind them, record promises and keep a log of every follow-up.",
  },
  overdue: { title: "Nothing is overdue" },
  due_today: { title: "No promises due today" },
  promised: { title: "No pending promises" },
  broken: { title: "No missed promises" },
};

export function CollectionsView() {
  const { can } = useSession();
  const [view, setView] = useState<CollectionView>("all");
  const [sort, setSort] = useState<Sort>("-overdue");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);

  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      collectionService.list({ view, sort, q: q || undefined, page, page_size: PAGE_SIZE }, signal),
    [view, sort, q, page],
  );
  const list = useApiResource(fetchPage);
  const summary = useApiResource(collectionService.summary);
  const rows = list.data?.data ?? [];
  const refresh = () => {
    list.reload();
    summary.reload();
  };

  const s = summary.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections"
        description="Who owes you, what's overdue, and who promised to pay when."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {s ? (
          <>
            <StatCard
              label="Customers owe you"
              value={inr(s.outstanding)}
              icon={HandCoins}
              hint={`${s.customers_owing} customer${s.customers_owing === 1 ? "" : "s"}`}
            />
            <StatCard
              label="Overdue"
              value={inr(s.overdue)}
              icon={AlertTriangle}
              tone={moneyToNumber(s.overdue) ? "danger" : "default"}
              hint={`${s.overdue_customers} customer${s.overdue_customers === 1 ? "" : "s"} late`}
            />
            <StatCard
              label="Promised today"
              value={inr(s.promises_due_today_amount)}
              icon={CalendarClock}
              tone={s.promises_due_today ? "warning" : "default"}
              hint={`${s.promises_due_today} promise${s.promises_due_today === 1 ? "" : "s"} due · ${inr(s.promised_pending)} promised in all`}
            />
            <StatCard
              label="Missed promises"
              value={String(s.broken_promises)}
              icon={CalendarX}
              tone={s.broken_promises ? "danger" : "default"}
              hint="Follow up, or record a new promise"
            />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)
        )}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBox
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search customer or phone"
          aria-label="Search customers who owe"
          className="lg:max-w-xs lg:flex-1"
        />
        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:ml-auto">
          <Tabs
            className="max-w-full min-w-0"
            value={view}
            onValueChange={(next) => {
              setView(next as CollectionView);
              setPage(1);
            }}
          >
            <TabsList className="max-w-full justify-start overflow-x-auto">
              <TabsTrigger value="all">All dues</TabsTrigger>
              <TabsTrigger value="overdue">Overdue</TabsTrigger>
              <TabsTrigger value="due_today">Due today</TabsTrigger>
              <TabsTrigger value="promised">Promised</TabsTrigger>
              <TabsTrigger value="broken">Missed</TabsTrigger>
            </TabsList>
          </Tabs>
          <Select value={sort} onValueChange={(next) => setSort(next as Sort)}>
            <SelectTrigger className="w-40" aria-label="Sort">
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
        <div className="grid gap-2" role="status" aria-label="Loading">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        q ? (
          <EmptyState icon={SearchX} title="No customers match" />
        ) : (
          <EmptyState icon={HandCoins} {...EMPTY[view]} />
        )
      ) : (
        <div className={cn("space-y-3 transition-opacity", list.loading && "opacity-60")}>
          <ul className="grid gap-3">
            {rows.map((row) => (
              <CollectionItem
                key={row.customer_id}
                row={row}
                canManage={can("collections:manage")}
                onChanged={refresh}
              />
            ))}
          </ul>
          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              itemLabel="customers"
            />
          ) : null}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Walk-in sales aren&apos;t listed here: there&apos;s nobody to follow up with.
      </p>
    </div>
  );
}

function CollectionItem({
  row,
  canManage,
  onChanged,
}: {
  row: CollectionRow;
  canManage: boolean;
  onChanged: () => void;
}) {
  const customer = { id: row.customer_id, name: row.name };
  return (
    <li>
      <Card className="gap-0 py-4">
        <CardContent className="grid gap-3 px-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <Link
                href={`/customers/${row.customer_id}`}
                className="font-medium text-brand-navy hover:underline"
              >
                {row.name}
              </Link>
              {row.phone ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatPhone(row.phone)}
                </span>
              ) : null}
            </div>
            <p className="text-sm">
              <span className="font-semibold tabular-nums">{inr(row.outstanding)}</span>
              <span className="text-muted-foreground">
                {" "}
                on {row.open_invoices} invoice{row.open_invoices === 1 ? "" : "s"}
              </span>
              {moneyToNumber(row.overdue) ? (
                <span className="text-destructive">
                  {" "}
                  · {inr(row.overdue)} overdue
                  {row.days_late ? ` (${row.days_late} days)` : ""}
                </span>
              ) : null}
            </p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {row.promise ? (
                <span className="flex items-center gap-1.5">
                  <OutcomeBadge outcome={row.promise.outcome} />
                  {inr(row.promise.amount)} by {formatDate(row.promise.promised_date)}
                </span>
              ) : null}
              <span>
                Last paid {row.last_payment_date ? formatDate(row.last_payment_date) : "never"}
              </span>
              {row.last_followup_at && row.last_followup_kind ? (
                <span>
                  Last follow-up: {FOLLOW_UP_KIND_LABEL[row.last_followup_kind]},{" "}
                  {formatActivityTime(row.last_followup_at)}
                </span>
              ) : (
                <span>No follow-up yet</span>
              )}
            </p>
          </div>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <ReminderDialog
                customer={customer}
                onSent={onChanged}
                trigger={
                  <Button size="sm">
                    <BellRing /> Remind
                  </Button>
                }
              />
              <PromiseDialog
                customer={customer}
                owed={row.outstanding}
                suggested={row.overdue}
                onSaved={onChanged}
                trigger={
                  <Button size="sm" variant="outline">
                    <CalendarCheck /> Promise
                  </Button>
                }
              />
              <FollowUpDialog
                customer={customer}
                onSaved={onChanged}
                trigger={
                  <Button size="sm" variant="outline" aria-label={`Log follow-up for ${row.name}`}>
                    <NotebookPen /> Log
                  </Button>
                }
              />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </li>
  );
}
