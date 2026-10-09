"use client";

import { Loader2, MessageCircle, ShieldCheck, ShieldOff } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatActivityTime } from "@/features/activity/describe";
import { useSession } from "@/features/auth/session-provider";
import { MessageList } from "@/features/messaging/components/message-list";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { messagingService } from "@/services/messaging-service";
import type { MessagingPreferences } from "@/types/messaging";

/** WhatsApp consent, email opt-out and the messages sent to this customer. */
export function CustomerMessagingCard({ customer }: { customer: { id: string; name: string } }) {
  const { can } = useSession();
  const fetchPrefs = useCallback(
    (signal: AbortSignal) => messagingService.preferences(customer.id, signal),
    [customer.id],
  );
  const prefs = useApiResource(fetchPrefs);
  const [override, setOverride] = useState<MessagingPreferences | null>(null);
  const data = override ?? prefs.data;
  const canEdit = can("customers:update");

  const update = async (input: Parameters<typeof messagingService.updatePreferences>[1]) => {
    try {
      setOverride(await messagingService.updatePreferences(customer.id, input));
      toast.success("Saved");
      return true;
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not save.");
      return false;
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Messages</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {prefs.error ? (
          <ErrorState onRetry={prefs.reload} />
        ) : !data ? (
          <Skeleton className="h-16" />
        ) : (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-lg border p-3">
              <p className="flex items-center gap-2 font-medium">
                {data.whatsapp_consent ? (
                  <ShieldCheck className="size-4 text-success" aria-hidden />
                ) : (
                  <ShieldOff className="size-4 text-muted-foreground" aria-hidden />
                )}
                WhatsApp {data.whatsapp_consent ? "allowed" : "not allowed"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.whatsapp_consent
                  ? `${data.whatsapp_consent_note ?? ""}${data.whatsapp_consent_at ? ` · ${formatActivityTime(data.whatsapp_consent_at)}` : ""}${data.whatsapp_consent_by ? ` · recorded by ${data.whatsapp_consent_by}` : ""}`
                  : data.whatsapp_opted_out_at
                    ? `Opted out ${formatActivityTime(data.whatsapp_opted_out_at)}`
                    : "Ask the customer before sending WhatsApp messages."}
              </p>
              {canEdit ? (
                data.whatsapp_consent ? (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto px-0"
                    onClick={() => void update({ whatsapp_consent: false })}
                  >
                    Record opt-out
                  </Button>
                ) : (
                  <ConsentDialog
                    customerName={customer.name}
                    onSave={(note) =>
                      update({ whatsapp_consent: true, whatsapp_consent_note: note })
                    }
                  />
                )
              ) : null}
            </div>
            <div className="rounded-lg border p-3">
              <p className="font-medium">
                Email {data.email_opted_out_at ? "turned off" : "allowed"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.email_opted_out_at
                  ? `Asked not to be emailed (${formatActivityTime(data.email_opted_out_at)}).`
                  : "Invoices, statements and reminders can be emailed."}
              </p>
              {canEdit ? (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  onClick={() => void update({ email_opt_out: !data.email_opted_out_at })}
                >
                  {data.email_opted_out_at
                    ? "Allow emails again"
                    : "Customer asked not to be emailed"}
                </Button>
              ) : null}
            </div>
          </div>
        )}
        {can("messages:view") ? (
          <MessageList filters={{ customer_id: customer.id }} pageSize={5} showCustomer={false} />
        ) : null}
      </CardContent>
    </Card>
  );
}

function ConsentDialog({
  customerName,
  onSave,
}: {
  customerName: string;
  onSave: (note: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setNote("");
      }}
    >
      <DialogTrigger asChild>
        <Button variant="link" size="sm" className="h-auto px-0">
          <MessageCircle /> Record agreement
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{customerName} agrees to WhatsApp messages</DialogTitle>
          <DialogDescription>
            WhatsApp requires the customer&apos;s permission before a business messages them. Record
            how they agreed. They can reply STOP at any time to opt out.
          </DialogDescription>
        </DialogHeader>
        <FormField id="consent-note" label="How did they agree?" required>
          <Input
            id="consent-note"
            value={note}
            maxLength={200}
            placeholder="e.g. Asked at the counter on 9 Oct"
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
        <DialogFooter>
          <Button
            disabled={saving || note.trim().length < 3}
            onClick={async () => {
              setSaving(true);
              if (await onSave(note.trim())) setOpen(false);
              setSaving(false);
            }}
          >
            {saving ? <Loader2 className="animate-spin" /> : null} Save agreement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
