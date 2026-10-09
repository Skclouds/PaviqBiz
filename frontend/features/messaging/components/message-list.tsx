"use client";

import { Mail, MessageCircle, RotateCw, Send } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PaginationControls } from "@/components/common/pagination-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatActivityTime } from "@/features/activity/describe";
import { useSession } from "@/features/auth/session-provider";
import { KIND_LABEL, STATUS_LABEL, STATUS_STYLE } from "@/features/messaging/constants";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { messagingService } from "@/services/messaging-service";
import type { CustomerMessage, MessageListParams, MessageStatus } from "@/types/messaging";

export function MessageStatusBadge({ status }: { status: MessageStatus }) {
  return (
    <Badge variant="secondary" className={cn("border-transparent", STATUS_STYLE[status])}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

/** Messages (newest first) with delivery status; failed ones can be retried. */
export function MessageList({
  filters,
  pageSize = 10,
  showCustomer = true,
}: {
  filters: Omit<MessageListParams, "page" | "page_size">;
  pageSize?: number;
  showCustomer?: boolean;
}) {
  const [page, setPage] = useState(1);
  const key = JSON.stringify(filters);
  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      messagingService.list(
        { ...(JSON.parse(key) as MessageListParams), page, page_size: pageSize },
        signal,
      ),
    [key, page, pageSize],
  );
  const list = useApiResource(fetchPage);
  const rows = list.data?.data ?? [];

  if (list.error) return <ErrorState onRetry={list.reload} />;
  if (!list.data) return <Skeleton className="h-24" />;
  if (rows.length === 0) {
    return <EmptyState icon={Send} title="No messages yet" className="py-6" />;
  }
  return (
    <div className="space-y-3">
      <ul className="divide-y">
        {rows.map((m) => (
          <MessageRow key={m.id} message={m} showCustomer={showCustomer} onChanged={list.reload} />
        ))}
      </ul>
      <PaginationControls
        pagination={list.data.pagination}
        onPageChange={setPage}
        itemLabel="messages"
      />
    </div>
  );
}

function MessageRow({
  message,
  showCustomer,
  onChanged,
}: {
  message: CustomerMessage;
  showCustomer: boolean;
  onChanged: () => void;
}) {
  const { can } = useSession();
  const [busy, setBusy] = useState(false);
  const Icon = message.channel === "WHATSAPP" ? MessageCircle : Mail;
  const retry = async () => {
    setBusy(true);
    try {
      await messagingService.retry(message.id);
      toast.success("Sending again");
      onChanged();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not retry.");
    } finally {
      setBusy(false);
    }
  };
  const when = message.read_at ?? message.delivered_at ?? message.sent_at ?? message.created_at;
  return (
    <li className="flex items-start justify-between gap-3 py-3 text-sm">
      <div className="min-w-0 space-y-0.5">
        <p className="flex flex-wrap items-center gap-2">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
          <span className="font-medium">{KIND_LABEL[message.kind]}</span>
          {showCustomer ? (
            <Link
              href={`/customers/${message.customer.id}`}
              className="text-brand-navy hover:underline"
            >
              {message.customer.name}
            </Link>
          ) : null}
          <MessageStatusBadge status={message.status} />
        </p>
        <p className="text-xs text-muted-foreground">
          To {message.to_address} · {formatActivityTime(when)}
          {message.created_by_name ? ` · by ${message.created_by_name}` : ""}
          {message.billable === false ? " · not charged" : ""}
        </p>
        {message.error_message ? (
          <p
            className={cn(
              "text-xs",
              message.status === "FAILED" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {message.error_message}
          </p>
        ) : null}
      </div>
      {message.status === "FAILED" && can("messages:send") ? (
        <Button size="sm" variant="outline" onClick={() => void retry()} disabled={busy}>
          <RotateCw /> Retry
        </Button>
      ) : null}
    </li>
  );
}
