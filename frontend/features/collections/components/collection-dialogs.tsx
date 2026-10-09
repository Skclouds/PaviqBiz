"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy, Loader2, MessageCircle } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ErrorState } from "@/components/common/error-state";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  FOLLOW_UP_KIND_LABEL,
  FOLLOW_UP_KINDS,
  whatsappMessageHref,
} from "@/features/collections/constants";
import { useApiResource } from "@/hooks/use-api-resource";
import { applyApiErrors } from "@/lib/form-errors";
import { ApiError } from "@/services/api-client";
import { collectionService } from "@/services/collection-service";
import type { FollowUpKind, ReminderTone } from "@/types/collection";
import { formatINR, todayDateOnly } from "@/utils/format";
import { moneyToNumber, parseScaled } from "@/utils/money";

interface CustomerRef {
  id: string;
  name: string;
}

// ---- reminder -------------------------------------------------------------------------------

const SENT_BY: FollowUpKind[] = ["WHATSAPP", "SMS", "EMAIL"];

/** Prepares a payment reminder to review, copy or open in WhatsApp. Nothing is sent by the app:
 * the person sends it and then marks it as sent, which logs a follow-up. */
export function ReminderDialog({
  customer,
  trigger,
  onSent,
}: {
  customer: CustomerRef;
  trigger: ReactNode;
  onSent?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {open ? (
          <ReminderBody
            customer={customer}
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

function ReminderBody({ customer, onSent }: { customer: CustomerRef; onSent: () => void }) {
  const [tone, setTone] = useState<ReminderTone>("friendly");
  const [draft, setDraft] = useState<{ tone: ReminderTone; text: string } | null>(null);
  const [sentBy, setSentBy] = useState<FollowUpKind>("WHATSAPP");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const fetchReminder = useCallback(
    (signal: AbortSignal) => collectionService.reminder(customer.id, tone, signal),
    [customer.id, tone],
  );
  const reminder = useApiResource(fetchReminder);
  const text = draft?.tone === tone ? draft.text : (reminder.data?.message ?? "");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Message copied");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it yourself.");
    }
  };

  const markSent = async () => {
    setSaving(true);
    try {
      await collectionService.followUp(customer.id, {
        kind: sentBy,
        note: `Payment reminder sent (${tone})`,
      });
      toast.success("Reminder logged");
      onSent();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Payment reminder for {customer.name}</DialogTitle>
        <DialogDescription>
          Check the message, then send it from your phone. PaviqBiz doesn&apos;t send it for you.
        </DialogDescription>
      </DialogHeader>
      <Tabs value={tone} onValueChange={(next) => setTone(next as ReminderTone)}>
        <TabsList>
          <TabsTrigger value="friendly">Friendly</TabsTrigger>
          <TabsTrigger value="firm">Firm</TabsTrigger>
        </TabsList>
      </Tabs>
      {reminder.error ? (
        <ErrorState
          message={reminder.error instanceof ApiError ? reminder.error.message : undefined}
          onRetry={reminder.reload}
        />
      ) : !reminder.data ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <label htmlFor="reminder-text" className="sr-only">
            Message
          </label>
          <Textarea
            id="reminder-text"
            rows={14}
            value={text}
            onChange={(e) => setDraft({ tone, text: e.target.value })}
            className="font-mono text-xs"
          />
          <div className="flex flex-wrap gap-2">
            {reminder.data.whatsapp_number ? (
              <Button asChild>
                <a
                  href={whatsappMessageHref(reminder.data.whatsapp_number, text)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle /> Open in WhatsApp
                </a>
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />} Copy message
            </Button>
          </div>
          {!reminder.data.whatsapp_number ? (
            <p className="text-xs text-muted-foreground">
              {reminder.data.phone
                ? "This number isn't a full mobile number with country code, so WhatsApp can't be opened directly. Copy the message instead."
                : "No phone number saved for this customer. Copy the message and send it your way."}
            </p>
          ) : null}
          <DialogFooter className="items-center gap-2 border-t pt-4 sm:justify-between">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Sent by</span>
              <Select value={sentBy} onValueChange={(v) => setSentBy(v as FollowUpKind)}>
                <SelectTrigger className="w-32" aria-label="Sent by">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SENT_BY.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {FOLLOW_UP_KIND_LABEL[kind]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button variant="secondary" onClick={() => void markSent()} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Check />} Mark as sent
            </Button>
          </DialogFooter>
        </>
      )}
    </div>
  );
}

// ---- promise to pay -------------------------------------------------------------------------

function promiseSchema(owed: string) {
  const owedPaise = parseScaled(owed, 2) ?? 0n;
  return z.object({
    amount: z
      .string()
      .trim()
      .refine((v) => (parseScaled(v, 2) ?? 0n) > 0n, "Enter an amount (up to 2 decimals)")
      .refine(
        (v) => (parseScaled(v, 2) ?? 0n) <= owedPaise,
        `More than they owe (${formatINR(moneyToNumber(owed))})`,
      ),
    promised_date: z
      .string()
      .min(1, "Pick a date")
      .refine((v) => v >= todayDateOnly(), "Can't be in the past"),
    note: z.string().trim().max(300),
  });
}

type PromiseValues = z.infer<ReturnType<typeof promiseSchema>>;
const PROMISE_FIELDS = ["amount", "promised_date", "note"] as const;

export function PromiseDialog({
  customer,
  owed,
  suggested,
  trigger,
  onSaved,
}: {
  customer: CustomerRef;
  /** What they owe now (the most a promise can be for). */
  owed: string;
  /** Pre-filled amount, e.g. the overdue part. */
  suggested?: string;
  trigger: ReactNode;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const defaults = (): PromiseValues => ({
    amount: suggested && moneyToNumber(suggested) > 0 ? suggested : owed,
    promised_date: "",
    note: "",
  });
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PromiseValues>({
    resolver: zodResolver(promiseSchema(owed)),
    defaultValues: defaults(),
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await collectionService.promise(customer.id, {
        amount: values.amount,
        promised_date: values.promised_date,
        note: values.note || undefined,
      });
      toast.success("Promise recorded");
      setOpen(false);
      onSaved();
    } catch (error) {
      setFormError(applyApiErrors(error, setError, PROMISE_FIELDS));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          reset(defaults());
          setFormError(null);
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Promise to pay: {customer.name}</DialogTitle>
            <DialogDescription>
              It counts as kept once their payments from today until the date add up to the amount.
              A new promise replaces one that is still pending.
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />
          <div className="grid grid-cols-2 gap-4">
            <FormField
              id="promise-amount"
              label="Amount (₹)"
              required
              error={errors.amount?.message}
            >
              <Input
                id="promise-amount"
                inputMode="decimal"
                className="tabular-nums"
                {...fieldAria("promise-amount", errors.amount?.message)}
                {...register("amount")}
              />
            </FormField>
            <FormField
              id="promise-date"
              label="Will pay by"
              required
              error={errors.promised_date?.message}
            >
              <Input
                id="promise-date"
                type="date"
                min={todayDateOnly()}
                {...fieldAria("promise-date", errors.promised_date?.message)}
                {...register("promised_date")}
              />
            </FormField>
          </div>
          <FormField id="promise-note" label="Note" error={errors.note?.message}>
            <Input
              id="promise-note"
              placeholder="e.g. Said on call, will pay by UPI"
              {...register("note")}
            />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Save promise
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- follow-up --------------------------------------------------------------------------------

const followUpSchema = z.object({
  kind: z.enum(FOLLOW_UP_KINDS as [FollowUpKind, ...FollowUpKind[]]),
  note: z.string().trim().max(500),
});
type FollowUpValues = z.infer<typeof followUpSchema>;

export function FollowUpDialog({
  customer,
  trigger,
  onSaved,
}: {
  customer: CustomerRef;
  trigger: ReactNode;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FollowUpValues>({
    resolver: zodResolver(followUpSchema),
    defaultValues: { kind: "CALL", note: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await collectionService.followUp(customer.id, {
        kind: values.kind,
        note: values.note || undefined,
      });
      toast.success("Follow-up saved");
      setOpen(false);
      onSaved();
    } catch (error) {
      setFormError(applyApiErrors(error, setError, ["kind", "note"]));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          reset({ kind: "CALL", note: "" });
          setFormError(null);
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Log a follow-up: {customer.name}</DialogTitle>
            <DialogDescription>Keep a record of every call, visit and message.</DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />
          <FormField id="followup-kind" label="What did you do?">
            <Controller
              control={control}
              name="kind"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="followup-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FOLLOW_UP_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {FOLLOW_UP_KIND_LABEL[kind]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
          <FormField id="followup-note" label="Notes" error={errors.note?.message}>
            <Textarea
              id="followup-note"
              rows={3}
              placeholder="e.g. Didn't pick up; will call again Monday"
              {...fieldAria("followup-note", errors.note?.message)}
              {...register("note")}
            />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
