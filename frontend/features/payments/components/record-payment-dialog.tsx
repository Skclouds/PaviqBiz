"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { IndianRupee, Loader2 } from "lucide-react";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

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
import { PAYMENT_METHODS } from "@/features/sales/constants";
import { applyApiErrors } from "@/lib/form-errors";
import { useT } from "@/lib/i18n";
import { msg } from "@/lib/i18n/messages-in-schemas";
import { saleService } from "@/services/sale-service";
import type { PaymentMethod, Sale } from "@/types/sale";
import { formatINR, todayDateOnly } from "@/utils/format";
import { moneyToNumber, parseScaled } from "@/utils/money";

const HINTED = ["UPI", "CHEQUE", "BANK_TRANSFER", "CARD"] as const;
type Hinted = (typeof HINTED)[number];
const isHinted = (m: PaymentMethod): m is Hinted => (HINTED as readonly string[]).includes(m);

function schemaFor(balance: string, saleDate: string, tooMuch: string) {
  const balancePaise = parseScaled(balance, 2) ?? 0n;
  return z.object({
    amount: z
      .string()
      .trim()
      .refine((v) => (parseScaled(v, 2) ?? 0n) > 0n, msg("errors.amountRequired"))
      .refine((v) => (parseScaled(v, 2) ?? 0n) <= balancePaise, tooMuch),
    payment_date: z
      .string()
      .min(1, msg("errors.dateRequired"))
      .refine((v) => v >= saleDate, msg("errors.beforeSale"))
      .refine((v) => v <= todayDateOnly(), msg("errors.future")),
    method: z.enum(PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]]),
    reference: z.string().trim().max(100),
    notes: z.string().trim().max(500),
  });
}

type Values = z.infer<ReturnType<typeof schemaFor>>;
const FIELDS = ["amount", "payment_date", "method", "reference", "notes"] as const;

export function RecordPaymentDialog({
  sale,
  onRecorded,
}: {
  sale: Sale;
  onRecorded: (sale: Sale) => void;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useT();
  const [formError, setFormError] = useState<string | null>(null);
  const defaults = (): Values => ({
    amount: sale.balance_due,
    payment_date: todayDateOnly(),
    method: "CASH",
    reference: "",
    notes: "",
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(
      schemaFor(
        sale.balance_due,
        sale.sale_date,
        t("payments.tooMuch", { amount: formatINR(moneyToNumber(sale.balance_due)) }),
      ),
    ),
    defaultValues: defaults(),
  });
  const method = useWatch({ control, name: "method" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const updated = await saleService.recordPayment(sale.id, values);
      toast.success(
        updated.payment_status === "PAID"
          ? t("payments.fullyPaid", { number: sale.display_number })
          : t("payments.stillDue", { amount: formatINR(moneyToNumber(updated.balance_due)) }),
      );
      setOpen(false);
      onRecorded(updated);
    } catch (error) {
      setFormError(applyApiErrors(error, setError, FIELDS));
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
      <DialogTrigger asChild>
        <Button>
          <IndianRupee /> {t("payments.record")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("payments.recordTitle", { number: sale.display_number })}</DialogTitle>
            <DialogDescription>
              {t("payments.balanceDue")}{" "}
              <span className="font-medium text-foreground">
                {formatINR(moneyToNumber(sale.balance_due))}
              </span>
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />
          <div className="grid grid-cols-2 gap-4">
            <FormField
              id="payment-amount"
              label={t("payments.amount")}
              required
              error={errors.amount?.message}
            >
              <Input
                id="payment-amount"
                inputMode="decimal"
                autoFocus
                className="tabular-nums"
                {...fieldAria("payment-amount", errors.amount?.message)}
                {...register("amount")}
              />
            </FormField>
            <FormField
              id="payment-date"
              label={t("payments.dateReceived")}
              required
              error={errors.payment_date?.message}
            >
              <Input
                id="payment-date"
                type="date"
                {...fieldAria("payment-date", errors.payment_date?.message)}
                {...register("payment_date")}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField
              id="payment-method"
              label={t("payments.method")}
              error={errors.method?.message}
            >
              <Controller
                control={control}
                name="method"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="payment-method" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {t(`methods.${m}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <FormField
              id="payment-reference"
              label={t("payments.reference")}
              error={errors.reference?.message}
            >
              <Input
                id="payment-reference"
                placeholder={
                  isHinted(method) ? t(`payments.hints.${method}`) : t("common.optional")
                }
                {...register("reference")}
              />
            </FormField>
          </div>
          <FormField id="payment-notes" label={t("payments.notes")} error={errors.notes?.message}>
            <Input id="payment-notes" placeholder={t("common.optional")} {...register("notes")} />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {t("payments.record")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
