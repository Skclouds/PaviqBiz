"use client";

import { AlertTriangle, IndianRupee, Mail, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/features/auth/session-provider";
import { MessageList } from "@/features/messaging/components/message-list";
import { CHANNEL_LABEL, STATUS_LABEL } from "@/features/messaging/constants";
import { useApiResource } from "@/hooks/use-api-resource";
import { messagingService } from "@/services/messaging-service";
import type { MessageChannel, MessageStatus } from "@/types/messaging";
import { formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const ALL = "all";

export function MessagesView() {
  const { can } = useSession();
  const usage = useApiResource(messagingService.usage);
  const [channel, setChannel] = useState<MessageChannel | typeof ALL>(ALL);
  const [status, setStatus] = useState<MessageStatus | typeof ALL>(ALL);
  const u = usage.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messages"
        description="Invoices, receipts, statements and reminders sent to customers, with their delivery status."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {u ? (
          <>
            <StatCard
              label="WhatsApp this month"
              value={String(u.whatsapp.sent)}
              icon={MessageCircle}
              hint={`${u.whatsapp.delivered} delivered · ${u.whatsapp.read} read${u.monthly_limit !== null ? ` · ${u.whatsapp_counted} of ${u.monthly_limit} allowed` : ""}`}
            />
            <StatCard
              label="Estimated WhatsApp cost"
              value={formatINR(moneyToNumber(u.whatsapp_estimated_cost))}
              icon={IndianRupee}
              hint={`${u.whatsapp_billable} billable, as reported by WhatsApp. Billed by Meta, not PaviqBiz.`}
            />
            <StatCard
              label="Emails this month"
              value={String(u.email.sent)}
              icon={Mail}
              hint="Accepted by the email server (inbox delivery isn't reported)."
            />
            <StatCard
              label="Failed"
              value={String(u.whatsapp.failed + u.email.failed)}
              icon={AlertTriangle}
              tone={u.whatsapp.failed + u.email.failed ? "danger" : "default"}
              hint={`${u.whatsapp.queued + u.email.queued} waiting to send or retrying`}
            />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)
        )}
      </div>

      {can("messaging:manage") ? (
        <p className="text-sm text-muted-foreground">
          Connect WhatsApp, set your cost per message and a monthly limit in{" "}
          <Link href="/settings?tab=messaging" className="text-brand-blue underline">
            Settings → Messaging
          </Link>
          .
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Select value={channel} onValueChange={(v) => setChannel(v as typeof channel)}>
          <SelectTrigger className="w-40" aria-label="Channel">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All channels</SelectItem>
            {(Object.keys(CHANNEL_LABEL) as MessageChannel[]).map((c) => (
              <SelectItem key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <SelectTrigger className="w-40" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any status</SelectItem>
            {(Object.keys(STATUS_LABEL) as MessageStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent>
          <MessageList
            pageSize={20}
            filters={{
              channel: channel === ALL ? undefined : channel,
              status: status === ALL ? undefined : status,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
