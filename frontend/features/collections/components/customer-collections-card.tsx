"use client";

import { BellRing, CalendarCheck, FileText, NotebookPen, Send, X } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { ErrorState } from "@/components/common/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth/session-provider";
import {
  FollowUpDialog,
  PromiseDialog,
  ReminderDialog,
} from "@/features/collections/components/collection-dialogs";
import {
  FOLLOW_UP_KIND_LABEL,
  OUTCOME_LABEL,
  OUTCOME_STYLE,
} from "@/features/collections/constants";
import { formatActivityTime } from "@/features/activity/describe";
import { SendMessageDialog } from "@/features/messaging/components/send-message-dialog";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { collectionService } from "@/services/collection-service";
import type { PaymentPromise, PromiseOutcome } from "@/types/collection";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const inr = (value: string) => formatINR(moneyToNumber(value));

export function OutcomeBadge({
  outcome,
  className,
}: {
  outcome: PromiseOutcome;
  className?: string;
}) {
  return (
    <Badge
      variant="secondary"
      className={cn("border-transparent", OUTCOME_STYLE[outcome], className)}
    >
      {OUTCOME_LABEL[outcome]}
    </Badge>
  );
}

/** Dues, promise to pay and follow-ups for one customer, with the collection actions. */
export function CustomerCollectionsCard({ customer }: { customer: { id: string; name: string } }) {
  const { can } = useSession();
  const fetchCard = useCallback(
    (signal: AbortSignal) => collectionService.forCustomer(customer.id, signal),
    [customer.id],
  );
  const card = useApiResource(fetchCard);
  const data = card.data;
  const manage = can("collections:manage");
  const owes = data ? moneyToNumber(data.outstanding) > 0 : false;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-brand-navy">Dues &amp; follow-up</CardTitle>
        <Button asChild variant="outline" size="sm">
          <Link href={`/customers/${customer.id}/statement`}>
            <FileText /> Statement
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {card.error ? (
          <ErrorState onRetry={card.reload} />
        ) : !data ? (
          <Skeleton className="h-24" />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Owes you</p>
                <p className="text-lg font-semibold text-brand-navy tabular-nums">
                  {inr(data.outstanding)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {data.open_invoices} open invoice{data.open_invoices === 1 ? "" : "s"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Overdue</p>
                <p
                  className={cn(
                    "text-lg font-semibold tabular-nums",
                    moneyToNumber(data.overdue) ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {inr(data.overdue)}
                </p>
                {data.days_late ? (
                  <p className="text-xs text-muted-foreground">
                    oldest {data.days_late} day{data.days_late === 1 ? "" : "s"} late
                  </p>
                ) : null}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Last payment</p>
                <p className="font-medium">
                  {data.last_payment_date ? formatDate(data.last_payment_date) : "None yet"}
                </p>
              </div>
            </div>

            {data.promise ? (
              <PromiseLine promise={data.promise} canCancel={manage} onChanged={card.reload} />
            ) : null}

            {manage && owes ? (
              <div className="flex flex-wrap gap-2">
                <ReminderDialog
                  customer={customer}
                  onSent={card.reload}
                  trigger={
                    <Button size="sm">
                      <BellRing /> Send reminder
                    </Button>
                  }
                />
                {can("messages:send") ? (
                  <SendMessageDialog
                    target={{ customer_id: customer.id, kind: "REMINDER" }}
                    customerName={customer.name}
                    onSent={card.reload}
                    trigger={
                      <Button size="sm" variant="outline">
                        <Send /> Send from PaviqBiz
                      </Button>
                    }
                  />
                ) : null}
                <PromiseDialog
                  customer={customer}
                  owed={data.outstanding}
                  suggested={data.overdue}
                  onSaved={card.reload}
                  trigger={
                    <Button size="sm" variant="outline">
                      <CalendarCheck /> Promise to pay
                    </Button>
                  }
                />
                <FollowUpDialog
                  customer={customer}
                  onSaved={card.reload}
                  trigger={
                    <Button size="sm" variant="outline">
                      <NotebookPen /> Log follow-up
                    </Button>
                  }
                />
              </div>
            ) : !owes ? (
              <p className="text-sm text-muted-foreground">Nothing is owed right now.</p>
            ) : null}

            {data.followups.length ? (
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Recent follow-ups</p>
                <ul className="space-y-2">
                  {data.followups.slice(0, 5).map((f) => (
                    <li key={f.id} className="text-sm">
                      <span className="font-medium">{FOLLOW_UP_KIND_LABEL[f.kind]}</span>
                      {f.note ? <span className="text-muted-foreground"> · {f.note}</span> : null}
                      <span className="block text-xs text-muted-foreground">
                        {formatActivityTime(f.created_at)}
                        {f.created_by_name ? ` · ${f.created_by_name}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function PromiseLine({
  promise,
  canCancel,
  onChanged,
}: {
  promise: PaymentPromise;
  canCancel: boolean;
  onChanged: () => void;
}) {
  const withdraw = async () => {
    try {
      await collectionService.cancelPromise(promise.id);
      toast.success("Promise withdrawn");
      onChanged();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not withdraw the promise.");
    }
  };
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
      <div>
        <p>
          <OutcomeBadge outcome={promise.outcome} className="mr-2" />
          {inr(promise.amount)} by {formatDate(promise.promised_date)}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {moneyToNumber(promise.paid_towards)
            ? `${inr(promise.paid_towards)} received towards it. `
            : ""}
          {promise.note ?? ""}
        </p>
      </div>
      {canCancel && promise.outcome !== "KEPT" ? (
        <ConfirmDialog
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label="Withdraw promise">
              <X />
            </Button>
          }
          title="Withdraw this promise?"
          description="It stays in the history, marked as withdrawn."
          confirmLabel="Withdraw"
          onConfirm={withdraw}
        />
      ) : null}
    </div>
  );
}
