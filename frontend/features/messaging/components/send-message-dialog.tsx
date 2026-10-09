"use client";

import { Loader2, Mail, MessageCircle, Paperclip, Send } from "lucide-react";
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { CHANNEL_LABEL, KIND_LABEL } from "@/features/messaging/constants";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { messagingService } from "@/services/messaging-service";
import type { MessageChannel, MessageTarget } from "@/types/messaging";
import { formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

interface SendMessageDialogProps {
  target: MessageTarget;
  customerName: string;
  trigger: ReactNode;
  onSent?: () => void;
}

/** Choose WhatsApp or email, see exactly what will be sent (and what it may cost), send. The
 * worker delivers it; the status shows in the message log. */
export function SendMessageDialog({
  target,
  customerName,
  trigger,
  onSent,
}: SendMessageDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {open ? (
          <SendBody
            target={target}
            customerName={customerName}
            onSent={() => {
              setOpen(false);
              onSent?.();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const ICON = { WHATSAPP: MessageCircle, EMAIL: Mail } as const;

function SendBody({
  target,
  customerName,
  onSent,
}: {
  target: MessageTarget;
  customerName: string;
  onSent: () => void;
}) {
  // Callers pass a new object each render: key on its contents so it is fetched once.
  const key = JSON.stringify(target);
  const fetchPreview = useCallback(
    () => messagingService.preview(JSON.parse(key) as MessageTarget),
    [key],
  );
  const preview = useApiResource(fetchPreview);
  const [chosen, setChosen] = useState<MessageChannel | null>(null);
  const [sending, setSending] = useState(false);

  const options = preview.data?.options ?? [];
  const firstAvailable = options.find((o) => o.available)?.channel ?? null;
  const channel = chosen ?? firstAvailable;
  const option = options.find((o) => o.channel === channel);

  const send = async () => {
    if (!channel) return;
    setSending(true);
    try {
      await messagingService.send({ ...target, channel });
      toast.success(
        `${KIND_LABEL[target.kind]} is being sent by ${CHANNEL_LABEL[channel]}. Check Messages for delivery.`,
      );
      onSent();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not send. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          Send {KIND_LABEL[target.kind].toLowerCase()} to {customerName}
        </DialogTitle>
        <DialogDescription>
          Sent from PaviqBiz by WhatsApp (your business number) or email.
        </DialogDescription>
      </DialogHeader>

      {preview.error ? (
        <ErrorState
          message={preview.error instanceof ApiError ? preview.error.message : undefined}
          onRetry={preview.reload}
        />
      ) : !preview.data ? (
        <Skeleton className="h-56" />
      ) : (
        <>
          <div role="radiogroup" aria-label="Send by" className="grid gap-2 sm:grid-cols-2">
            {options.map((o) => {
              const Icon = ICON[o.channel];
              const selected = channel === o.channel;
              return (
                <button
                  key={o.channel}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={!o.available}
                  onClick={() => setChosen(o.channel)}
                  className={cn(
                    "rounded-lg border p-3 text-left text-sm transition-colors disabled:cursor-not-allowed",
                    selected ? "border-brand-blue bg-brand-tint" : "hover:bg-accent/50",
                    !o.available && "opacity-70",
                  )}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Icon className="size-4" aria-hidden /> {CHANNEL_LABEL[o.channel]}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {o.available ? o.to : o.reason}
                  </span>
                </button>
              );
            })}
          </div>

          {!firstAvailable ? (
            <p className="text-sm text-muted-foreground">
              Neither channel can be used yet. Add the customer&apos;s email or record their
              WhatsApp agreement on their{" "}
              <Link href={`/customers/${target.customer_id}`} className="text-brand-blue underline">
                customer page
              </Link>
              .
            </p>
          ) : null}

          {channel ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {channel === "EMAIL" ? `Subject: ${preview.data.subject}` : "WhatsApp message"}
              </p>
              <pre className="max-h-56 overflow-y-auto rounded-lg bg-muted/50 p-3 text-xs whitespace-pre-wrap">
                {channel === "EMAIL" ? preview.data.email_text : preview.data.whatsapp_text}
              </pre>
              {preview.data.attachment ? (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Paperclip className="size-3.5" aria-hidden /> {preview.data.attachment}
                </p>
              ) : null}
              {channel === "WHATSAPP" ? (
                <p className="text-xs text-muted-foreground">
                  {option?.estimated_cost
                    ? `Meta charges your WhatsApp account about ${formatINR(moneyToNumber(option.estimated_cost))} for this message (your rate in Settings). `
                    : "Meta may charge your WhatsApp account for this message. "}
                  {preview.data.monthly_limit !== null
                    ? `${preview.data.whatsapp_counted} of ${preview.data.monthly_limit} this month.`
                    : `${preview.data.whatsapp_counted} sent this month.`}
                </p>
              ) : null}
            </div>
          ) : null}

          <DialogFooter>
            <Button onClick={() => void send()} disabled={!channel || sending}>
              {sending ? <Loader2 className="animate-spin" /> : <Send />}
              {channel ? `Send by ${CHANNEL_LABEL[channel]}` : "Send"}
            </Button>
          </DialogFooter>
        </>
      )}
    </div>
  );
}
