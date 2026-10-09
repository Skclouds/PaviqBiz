"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Ban, Loader2, Send, Wallet } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { EmptyState } from "@/components/common/empty-state";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Badge } from "@/components/ui/badge";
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
import { Textarea } from "@/components/ui/textarea";
import { useSession } from "@/features/auth/session-provider";
import { SendMessageDialog } from "@/features/messaging/components/send-message-dialog";
import { ReceiptButton } from "@/features/payments/components/receipt-button";
import { RecordPaymentDialog } from "@/features/payments/components/record-payment-dialog";
import { useT } from "@/lib/i18n";
import { msg } from "@/lib/i18n/messages-in-schemas";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { paymentService } from "@/services/sale-service";
import type { Payment, Sale } from "@/types/sale";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

interface SalePaymentsCardProps {
  sale: Sale;
  onChanged: (sale: Sale) => void;
}

/** Payments section of the sale page: list, record, void. */
export function SalePaymentsCard({ sale, onChanged }: SalePaymentsCardProps) {
  const { can } = useSession();
  const { t } = useT();
  const canRecord =
    can("payments:create") && sale.status === "COMPLETED" && moneyToNumber(sale.balance_due) > 0;

  return (
    <Card className="print:hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-brand-navy">{t("payments.title")}</CardTitle>
        {canRecord ? <RecordPaymentDialog sale={sale} onRecorded={onChanged} /> : null}
      </CardHeader>
      <CardContent>
        {sale.payments.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title={t("payments.none")}
            description={sale.status === "CANCELLED" ? undefined : t("payments.noneHint")}
          />
        ) : (
          <ul className="divide-y">
            {sale.payments.map((payment) => (
              <PaymentRow
                key={payment.id}
                payment={payment}
                canVoid={can("payments:void")}
                canSend={can("messages:send")}
                onVoided={onChanged}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function PaymentRow({
  payment,
  canVoid,
  canSend,
  onVoided,
}: {
  payment: Payment;
  canVoid: boolean;
  canSend: boolean;
  onVoided: (sale: Sale) => void;
}) {
  const { t } = useT();
  return (
    <li className="flex items-start justify-between gap-3 py-3 text-sm">
      <div className={cn("min-w-0", payment.is_voided && "text-muted-foreground")}>
        <p className="font-medium">
          {formatDate(payment.payment_date)} · {t(`methods.${payment.method}`)}
          {payment.is_voided ? (
            <Badge variant="outline" className="ml-2">
              {t("payments.voided")}
            </Badge>
          ) : null}
        </p>
        {payment.reference ? (
          <p className="text-xs text-muted-foreground">
            {t("payments.ref", { reference: payment.reference })}
          </p>
        ) : null}
        {payment.notes ? <p className="text-xs text-muted-foreground">{payment.notes}</p> : null}
        {payment.is_voided && payment.void_reason ? (
          <p className="text-xs text-muted-foreground">
            {t("payments.voidedReason", { reason: payment.void_reason })}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <span
          className={cn(
            "font-medium tabular-nums",
            payment.is_voided && "text-muted-foreground line-through",
          )}
        >
          {formatINR(moneyToNumber(payment.amount))}
        </span>
        <ReceiptButton payment={payment} />
        {canSend && payment.customer && !payment.is_voided ? (
          <SendMessageDialog
            target={{ customer_id: payment.customer.id, kind: "RECEIPT", payment_id: payment.id }}
            customerName={payment.customer.name}
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label="Send receipt to customer">
                <Send />
              </Button>
            }
          />
        ) : null}
        {canVoid && !payment.is_voided ? (
          <VoidPaymentDialog payment={payment} onVoided={onVoided} />
        ) : null}
      </div>
    </li>
  );
}

const voidSchema = z.object({
  reason: z.string().trim().min(3, msg("errors.reasonRequired")).max(300),
});

function VoidPaymentDialog({
  payment,
  onVoided,
}: {
  payment: Payment;
  onVoided: (sale: Sale) => void;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useT();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof voidSchema>>({
    resolver: zodResolver(voidSchema),
    defaultValues: { reason: "" },
  });

  const onSubmit = handleSubmit(async ({ reason }) => {
    try {
      const sale = await paymentService.void(payment.id, reason);
      toast.success(t("payments.voidedToast"));
      setOpen(false);
      onVoided(sale);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t("payments.voidFailed"));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("payments.voidLabel", { amount: formatINR(moneyToNumber(payment.amount)) })}
        >
          <Ban />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("payments.voidTitle")}</DialogTitle>
            <DialogDescription>
              {t("payments.voidDescription", {
                amount: formatINR(moneyToNumber(payment.amount)),
                date: formatDate(payment.payment_date),
              })}
            </DialogDescription>
          </DialogHeader>
          <FormField
            id="void-reason"
            label={t("common.reason")}
            required
            error={errors.reason?.message}
          >
            <Textarea
              id="void-reason"
              rows={2}
              placeholder={t("payments.voidPlaceholder")}
              {...fieldAria("void-reason", errors.reason?.message)}
              {...register("reason")}
            />
          </FormField>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {t("payments.voidButton")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
