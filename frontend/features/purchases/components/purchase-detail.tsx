"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Ban, History, IndianRupee, Loader2, Pencil, Wallet } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { FormAlert } from "@/components/forms/form-alert";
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
import { Input } from "@/components/ui/input";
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
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { describeActivity, formatActivityTime } from "@/features/activity/describe";
import { useSession } from "@/features/auth/session-provider";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from "@/features/sales/constants";
import { SaleStatusBadge } from "@/features/sales/components/sale-status-badge";
import { useApiResource } from "@/hooks/use-api-resource";
import { applyApiErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { purchaseService } from "@/services/purchase-service";
import type { Purchase, SupplierPayment } from "@/types/purchase";
import type { PaymentMethod } from "@/types/sale";
import { formatDate, formatINR, todayDateOnly } from "@/utils/format";
import { moneyToNumber, parseScaled } from "@/utils/money";

const inr = (value: string) => formatINR(moneyToNumber(value));

export function PurchaseDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const fetchPurchase = useCallback((signal: AbortSignal) => purchaseService.get(id, signal), [id]);
  const fetchActivity = useCallback(
    (signal: AbortSignal) => purchaseService.activity(id, signal),
    [id],
  );
  const resource = useApiResource(fetchPurchase);
  const activity = useApiResource(fetchActivity);
  const [override, setOverride] = useState<Purchase | null>(null);
  const purchase = override?.id === id ? override : resource.data;

  const onChanged = (updated: Purchase) => {
    setOverride(updated);
    activity.reload();
  };

  if (resource.error) {
    const notFound = resource.error instanceof ApiError && resource.error.status === 404;
    return (
      <div className="space-y-4">
        <BackLink />
        {notFound ? (
          <EmptyState title="Purchase bill not found" />
        ) : (
          <ErrorState onRetry={resource.reload} />
        )}
      </div>
    );
  }
  if (!purchase) return <PurchaseDetailSkeleton />;

  const cancelled = purchase.status === "CANCELLED";
  const locked = cancelled || moneyToNumber(purchase.amount_paid) > 0;
  const manage = can("purchases:manage");

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand-navy">
              Purchase {purchase.display_number}
            </h1>
            <SaleStatusBadge
              status={purchase.status}
              paymentStatus={purchase.payment_status}
              overdue={purchase.is_overdue}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            {purchase.bill_number ? `Supplier bill ${purchase.bill_number} · ` : ""}
            {formatDate(purchase.bill_date)}
            {purchase.due_date && !cancelled ? ` · Pay by ${formatDate(purchase.due_date)}` : ""}
          </p>
          <p className="text-sm text-muted-foreground">
            {purchase.supply_type === "INTER"
              ? "IGST (supplier in another state)"
              : "CGST + SGST (supplier in your state)"}
          </p>
        </div>
        {manage && !locked ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href={`/purchases/${purchase.id}/edit`}>
                <Pencil /> Edit
              </Link>
            </Button>
            <CancelPurchaseDialog purchase={purchase} onCancelled={onChanged} />
          </div>
        ) : null}
      </div>

      {cancelled ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
          <p className="font-medium text-destructive">
            This bill was cancelled and its stock taken back out.
          </p>
          {purchase.cancel_reason ? (
            <p className="text-muted-foreground">Reason: {purchase.cancel_reason}</p>
          ) : null}
        </div>
      ) : null}

      <Card className="gap-0 py-4">
        <CardContent className="grid gap-1 px-5 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Supplier</p>
            <Link
              href={`/suppliers/${purchase.supplier.id}`}
              className="font-medium text-brand-navy hover:underline"
            >
              {purchase.supplier.name}
            </Link>
            {purchase.supplier_gstin ? (
              <p className="text-muted-foreground">GSTIN {purchase.supplier_gstin}</p>
            ) : (
              <p className="text-muted-foreground">No GSTIN: no input GST to claim</p>
            )}
          </div>
          <div className="sm:text-right">
            <p className="text-xs text-muted-foreground">You owe on this bill</p>
            <p className="text-xl font-semibold text-brand-navy tabular-nums">
              {inr(purchase.balance_due)}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Item</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="hidden text-right sm:table-cell">GST</TableHead>
              <TableHead className="pr-6 text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {purchase.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="pl-6 whitespace-normal">
                  <p className="font-medium">{item.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      item.product_id ? "Added to stock" : "Not stocked",
                      item.hsn_code && `HSN/SAC ${item.hsn_code}`,
                      moneyToNumber(item.discount) && `Discount ${inr(item.discount)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {item.quantity} {item.unit ?? ""}
                </TableCell>
                <TableCell className="text-right tabular-nums">{inr(item.unit_cost)}</TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  {moneyToNumber(item.tax_rate) ? `${Number(item.tax_rate)}%` : "—"}
                </TableCell>
                <TableCell className="pr-6 text-right font-medium tabular-nums">
                  {inr(item.total)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter className="bg-transparent">
            <TotalRow label="Subtotal" value={inr(purchase.subtotal)} />
            {moneyToNumber(purchase.discount_total) ? (
              <TotalRow label="Discount" value={`− ${inr(purchase.discount_total)}`} />
            ) : null}
            {moneyToNumber(purchase.tax_total) ? (
              purchase.supply_type === "INTER" ? (
                <TotalRow label="IGST" value={inr(purchase.igst_total)} />
              ) : (
                <>
                  <TotalRow label="CGST" value={inr(purchase.cgst_total)} />
                  <TotalRow label="SGST/UTGST" value={inr(purchase.sgst_total)} />
                </>
              )
            ) : null}
            <TotalRow label="Total" value={inr(purchase.total)} strong />
            {moneyToNumber(purchase.amount_paid) ? (
              <TotalRow label="Paid" value={inr(purchase.amount_paid)} />
            ) : null}
          </TableFooter>
        </Table>
      </Card>

      {purchase.notes ? (
        <Card className="gap-0 py-4">
          <CardContent className="px-5 text-sm whitespace-pre-line">{purchase.notes}</CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-brand-navy">Payments to supplier</CardTitle>
          {manage && !cancelled && moneyToNumber(purchase.balance_due) > 0 ? (
            <PaySupplierDialog purchase={purchase} onPaid={onChanged} />
          ) : null}
        </CardHeader>
        <CardContent>
          {purchase.payments.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="No payments yet"
              description={cancelled ? undefined : "Record what you pay, in full or in parts."}
            />
          ) : (
            <ul className="divide-y">
              {purchase.payments.map((payment) => (
                <PaymentRow
                  key={payment.id}
                  payment={payment}
                  action={
                    manage && !payment.is_voided ? (
                      <VoidPaymentDialog payment={payment} onVoided={onChanged} />
                    ) : null
                  }
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-brand-navy">Activity</CardTitle>
        </CardHeader>
        <CardContent>
          {activity.error ? (
            <ErrorState onRetry={activity.reload} />
          ) : !activity.data ? (
            <Skeleton className="h-12" />
          ) : activity.data.length === 0 ? (
            <EmptyState icon={History} title="No activity yet" />
          ) : (
            <ol className="space-y-3">
              {activity.data.map((entry) => (
                <li key={entry.id} className="flex justify-between gap-4 text-sm">
                  <span>{describeActivity(entry)}</span>
                  <time
                    dateTime={entry.created_at}
                    className="shrink-0 text-xs text-muted-foreground"
                  >
                    {formatActivityTime(entry.created_at)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PaymentRow({ payment, action }: { payment: SupplierPayment; action: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 py-3 text-sm">
      <div className={cn("min-w-0", payment.is_voided && "text-muted-foreground")}>
        <p className="font-medium">
          {formatDate(payment.payment_date)} · {PAYMENT_METHOD_LABEL[payment.method]}
          {payment.is_voided ? (
            <Badge variant="outline" className="ml-2">
              Voided
            </Badge>
          ) : null}
        </p>
        {payment.reference ? (
          <p className="text-xs text-muted-foreground">Ref: {payment.reference}</p>
        ) : null}
        {payment.notes ? <p className="text-xs text-muted-foreground">{payment.notes}</p> : null}
        {payment.is_voided && payment.void_reason ? (
          <p className="text-xs text-muted-foreground">Voided: {payment.void_reason}</p>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <span
          className={cn(
            "font-medium tabular-nums",
            payment.is_voided && "text-muted-foreground line-through",
          )}
        >
          {inr(payment.amount)}
        </span>
        {action}
      </div>
    </li>
  );
}

function payInputSchema(balance: string, billDate: string) {
  const balancePaise = parseScaled(balance, 2) ?? 0n;
  return z.object({
    amount: z
      .string()
      .trim()
      .refine((v) => (parseScaled(v, 2) ?? 0n) > 0n, "Enter an amount (up to 2 decimals)")
      .refine(
        (v) => (parseScaled(v, 2) ?? 0n) <= balancePaise,
        `Can't be more than what you owe (${inr(balance)})`,
      ),
    payment_date: z
      .string()
      .min(1, "Pick a date")
      .refine((v) => v >= billDate, "Can't be before the bill date")
      .refine((v) => v <= todayDateOnly(), "Can't be in the future"),
    method: z.enum(PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]]),
    reference: z.string().trim().max(100),
    notes: z.string().trim().max(500),
  });
}

type PayValues = z.infer<ReturnType<typeof payInputSchema>>;
const PAY_FIELDS = ["amount", "payment_date", "method", "reference", "notes"] as const;

function PaySupplierDialog({
  purchase,
  onPaid,
}: {
  purchase: Purchase;
  onPaid: (purchase: Purchase) => void;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const defaults = (): PayValues => ({
    amount: purchase.balance_due,
    payment_date: todayDateOnly(),
    method: "BANK_TRANSFER",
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
  } = useForm<PayValues>({
    resolver: zodResolver(payInputSchema(purchase.balance_due, purchase.bill_date)),
    defaultValues: defaults(),
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const updated = await purchaseService.pay(purchase.id, values);
      toast.success(
        updated.payment_status === "PAID"
          ? `Payment recorded. ${purchase.display_number} is fully paid.`
          : `Payment recorded. You still owe ${inr(updated.balance_due)}.`,
      );
      setOpen(false);
      onPaid(updated);
    } catch (error) {
      setFormError(applyApiErrors(error, setError, PAY_FIELDS));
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
          <IndianRupee /> Pay supplier
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Pay {purchase.supplier.name}</DialogTitle>
            <DialogDescription>
              Against {purchase.display_number}. You owe{" "}
              <span className="font-medium text-foreground">{inr(purchase.balance_due)}</span>.
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />
          <div className="grid grid-cols-2 gap-4">
            <FormField id="pay-amount" label="Amount (₹)" required error={errors.amount?.message}>
              <Input
                id="pay-amount"
                inputMode="decimal"
                autoFocus
                className="tabular-nums"
                {...fieldAria("pay-amount", errors.amount?.message)}
                {...register("amount")}
              />
            </FormField>
            <FormField
              id="pay-date"
              label="Date paid"
              required
              error={errors.payment_date?.message}
            >
              <Input
                id="pay-date"
                type="date"
                {...fieldAria("pay-date", errors.payment_date?.message)}
                {...register("payment_date")}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField id="pay-method" label="Method" error={errors.method?.message}>
              <Controller
                control={control}
                name="method"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="pay-method" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {PAYMENT_METHOD_LABEL[m]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <FormField id="pay-reference" label="Reference" error={errors.reference?.message}>
              <Input id="pay-reference" placeholder="UTR / cheque no." {...register("reference")} />
            </FormField>
          </div>
          <FormField id="pay-notes" label="Notes" error={errors.notes?.message}>
            <Input id="pay-notes" placeholder="Optional" {...register("notes")} />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Record payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const reasonSchema = z.object({
  reason: z.string().trim().min(3, "Please give a short reason").max(300),
});

function ReasonDialog({
  trigger,
  title,
  description,
  placeholder,
  confirmLabel,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  placeholder: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof reasonSchema>>({
    resolver: zodResolver(reasonSchema),
    defaultValues: { reason: "" },
  });
  const onSubmit = handleSubmit(async ({ reason }) => {
    if (await onConfirm(reason)) setOpen(false);
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <FormField id="reason" label="Reason" required error={errors.reason?.message}>
            <Textarea
              id="reason"
              rows={2}
              placeholder={placeholder}
              {...fieldAria("reason", errors.reason?.message)}
              {...register("reason")}
            />
          </FormField>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelPurchaseDialog({
  purchase,
  onCancelled,
}: {
  purchase: Purchase;
  onCancelled: (purchase: Purchase) => void;
}) {
  return (
    <ReasonDialog
      trigger={
        <Button variant="outline" className="text-destructive hover:text-destructive">
          <Ban /> Cancel bill
        </Button>
      }
      title={`Cancel purchase ${purchase.display_number}?`}
      description="Its stock is taken back out and it stops counting towards purchases and what you owe. It stays in your records, marked as cancelled. This can't be undone."
      placeholder="e.g. Entered twice, goods returned"
      confirmLabel="Cancel bill"
      onConfirm={async (reason) => {
        try {
          onCancelled(await purchaseService.cancel(purchase.id, reason));
          toast.success(`Purchase ${purchase.display_number} cancelled`);
          return true;
        } catch (error) {
          toast.error(error instanceof ApiError ? error.message : "Could not cancel the bill.");
          return false;
        }
      }}
    />
  );
}

function VoidPaymentDialog({
  payment,
  onVoided,
}: {
  payment: SupplierPayment;
  onVoided: (purchase: Purchase) => void;
}) {
  return (
    <ReasonDialog
      trigger={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Void payment of ${inr(payment.amount)}`}
        >
          <Ban />
        </Button>
      }
      title="Void this payment?"
      description={`${inr(payment.amount)} on ${formatDate(payment.payment_date)} will stop counting towards the bill. It stays in the records, marked as voided.`}
      placeholder="e.g. Cheque bounced, entered twice"
      confirmLabel="Void payment"
      onConfirm={async (reason) => {
        try {
          onVoided(await purchaseService.voidPayment(payment.id, reason));
          toast.success("Payment voided");
          return true;
        } catch (error) {
          toast.error(error instanceof ApiError ? error.message : "Could not void the payment.");
          return false;
        }
      }}
    />
  );
}

function TotalRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <TableRow className="border-0 hover:bg-transparent">
      <TableCell colSpan={3} className="hidden sm:table-cell" />
      <TableCell
        className={
          strong ? "pl-6 font-semibold sm:pl-2" : "pl-6 font-normal text-muted-foreground sm:pl-2"
        }
      >
        {label}
      </TableCell>
      <TableCell
        className={
          strong
            ? "pr-6 text-right text-base font-semibold tabular-nums"
            : "pr-6 text-right font-normal tabular-nums"
        }
      >
        {value}
      </TableCell>
    </TableRow>
  );
}

function BackLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
      <Link href="/purchases">
        <ArrowLeft /> Purchases
      </Link>
    </Button>
  );
}

export function PurchaseDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading purchase">
      <Skeleton className="h-6 w-20" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-24" />
      <Skeleton className="h-64" />
    </div>
  );
}
