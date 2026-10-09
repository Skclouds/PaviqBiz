"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, ArrowLeft, Ban, History, Loader2, Pencil, Send } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { FormField, fieldAria } from "@/components/forms/form-field";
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
import { SendMessageDialog } from "@/features/messaging/components/send-message-dialog";
import { SalePaymentsCard } from "@/features/payments/components/sale-payments-card";
import { InvoiceActions } from "@/features/sales/components/invoice-actions";
import { SaleStatusBadge } from "@/features/sales/components/sale-status-badge";
import { useApiResource } from "@/hooks/use-api-resource";
import { useT } from "@/lib/i18n";
import { msg } from "@/lib/i18n/messages-in-schemas";
import { ApiError } from "@/services/api-client";
import { saleService } from "@/services/sale-service";
import type { Sale } from "@/types/sale";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";
import { formatPhone } from "@/utils/phone";

const inr = (value: string) => formatINR(moneyToNumber(value));

export function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const { t } = useT();
  const fetchSale = useCallback((signal: AbortSignal) => saleService.get(id, signal), [id]);
  const fetchActivity = useCallback(
    (signal: AbortSignal) => saleService.activity(id, signal),
    [id],
  );
  const resource = useApiResource(fetchSale);
  const activity = useApiResource(fetchActivity);
  const [override, setOverride] = useState<Sale | null>(null);
  const sale = override?.id === id ? override : resource.data;

  if (resource.error) {
    const notFound = resource.error instanceof ApiError && resource.error.status === 404;
    return (
      <div className="space-y-4">
        <BackLink />
        {notFound ? (
          <EmptyState title={t("sales.detail.notFound")} />
        ) : (
          <ErrorState onRetry={resource.reload} />
        )}
      </div>
    );
  }
  if (!sale) return <SaleDetailSkeleton />;

  const cancelled = sale.status === "CANCELLED";
  const locked = cancelled || moneyToNumber(sale.amount_paid) > 0;

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand-navy">
              {t("sales.detail.title", { number: sale.display_number })}
            </h1>
            <SaleStatusBadge
              status={sale.status}
              paymentStatus={sale.payment_status}
              overdue={sale.is_overdue}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            {sale.invoice_title} · {formatDate(sale.sale_date)}
            {sale.due_date && !cancelled
              ? ` · ${t("sales.detail.paymentDue", { date: formatDate(sale.due_date) })}`
              : ""}
          </p>
          {sale.place_of_supply_label ? (
            <p className="text-sm text-muted-foreground">
              {t("sales.detail.placeOfSupply", { place: sale.place_of_supply_label })} ·{" "}
              {sale.supply_type === "INTER"
                ? t("sales.detail.igst")
                : t("sales.detail.cgstSgst", { tax: sale.state_tax_name })}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <InvoiceActions sale={sale} />
          {can("messages:send") && sale.customer && !cancelled ? (
            <SendMessageDialog
              target={{ customer_id: sale.customer.id, kind: "INVOICE", sale_id: sale.id }}
              customerName={sale.customer.name}
              trigger={
                <Button variant="outline">
                  <Send /> Send to customer
                </Button>
              }
            />
          ) : null}
          {can("sales:update") && !locked ? (
            <Button asChild variant="outline">
              <Link href={`/sales/${sale.id}/edit`}>
                <Pencil /> {t("common.edit")}
              </Link>
            </Button>
          ) : null}
          {can("sales:cancel") && !locked ? (
            <CancelSaleDialog
              sale={sale}
              onCancelled={(updated) => {
                setOverride(updated);
                activity.reload();
              }}
            />
          ) : null}
        </div>
      </div>

      {cancelled ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
          <p className="font-medium text-destructive">{t("sales.detail.cancelled")}</p>
          {sale.cancel_reason ? (
            <p className="text-muted-foreground">
              {t("sales.detail.reason", { reason: sale.cancel_reason })}
            </p>
          ) : null}
        </div>
      ) : null}

      {sale.invoice_checks.length ? <InvoiceChecks checks={sale.invoice_checks} /> : null}

      <Card className="gap-0 py-4">
        <CardContent className="grid gap-1 px-5 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">{t("sales.detail.billedTo")}</p>
            {sale.customer ? (
              <>
                <Link
                  href={`/customers/${sale.customer.id}`}
                  className="font-medium text-brand-navy hover:underline print:no-underline"
                >
                  {sale.customer.name}
                </Link>
                {sale.customer.phone ? (
                  <p className="text-muted-foreground">{formatPhone(sale.customer.phone)}</p>
                ) : null}
                {sale.buyer?.gstin ? (
                  <p className="text-muted-foreground">GSTIN {sale.buyer.gstin}</p>
                ) : null}
              </>
            ) : (
              <p className="font-medium">{t("common.walkIn")}</p>
            )}
          </div>
          <div className="sm:text-right">
            <p className="text-xs text-muted-foreground">{t("sales.detail.balanceDue")}</p>
            <p className="text-xl font-semibold text-brand-navy tabular-nums">
              {inr(sale.balance_due)}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">{t("sales.detail.item")}</TableHead>
              <TableHead className="text-right">{t("sales.detail.qty")}</TableHead>
              <TableHead className="text-right">{t("sales.detail.rate")}</TableHead>
              <TableHead className="hidden text-right sm:table-cell print:table-cell">
                GST
              </TableHead>
              <TableHead className="pr-6 text-right">{t("sales.detail.amount")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sale.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="pl-6 whitespace-normal">
                  <p className="font-medium">{item.description}</p>
                  {item.hsn_code || moneyToNumber(item.discount) ? (
                    <p className="text-xs text-muted-foreground">
                      {[
                        item.hsn_code && `HSN/SAC ${item.hsn_code}`,
                        moneyToNumber(item.discount) &&
                          t("sales.detail.discountOf", { amount: inr(item.discount) }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {item.quantity} {item.unit ?? ""}
                </TableCell>
                <TableCell className="text-right tabular-nums">{inr(item.unit_price)}</TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell print:table-cell">
                  {moneyToNumber(item.tax_rate) ? `${Number(item.tax_rate)}%` : "—"}
                </TableCell>
                <TableCell className="pr-6 text-right font-medium tabular-nums">
                  {inr(item.total)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter className="bg-transparent">
            <TotalRow label={t("sales.detail.subtotal")} value={inr(sale.subtotal)} />
            {moneyToNumber(sale.discount_total) ? (
              <TotalRow
                label={t("sales.detail.discount")}
                value={`− ${inr(sale.discount_total)}`}
              />
            ) : null}
            {moneyToNumber(sale.tax_total) ? (
              sale.supply_type === "INTER" ? (
                <TotalRow label="IGST" value={inr(sale.igst_total)} />
              ) : (
                <>
                  <TotalRow label="CGST" value={inr(sale.cgst_total)} />
                  <TotalRow label={sale.state_tax_name} value={inr(sale.sgst_total)} />
                </>
              )
            ) : null}
            <TotalRow label={t("sales.detail.total")} value={inr(sale.total)} strong />
            {moneyToNumber(sale.amount_paid) ? (
              <TotalRow label={t("sales.detail.paid")} value={inr(sale.amount_paid)} />
            ) : null}
          </TableFooter>
        </Table>
      </Card>

      {sale.notes ? (
        <Card className="gap-0 py-4">
          <CardContent className="px-5 text-sm whitespace-pre-line">{sale.notes}</CardContent>
        </Card>
      ) : null}

      <SalePaymentsCard
        sale={sale}
        onChanged={(updated) => {
          setOverride(updated);
          activity.reload();
        }}
      />

      <Card className="print:hidden">
        <CardHeader>
          <CardTitle className="text-brand-navy">{t("sales.detail.activity")}</CardTitle>
        </CardHeader>
        <CardContent>
          {activity.error ? (
            <ErrorState onRetry={activity.reload} />
          ) : !activity.data ? (
            <Skeleton className="h-12" />
          ) : activity.data.length === 0 ? (
            <EmptyState icon={History} title={t("sales.detail.noActivity")} />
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

function InvoiceChecks({ checks }: { checks: Sale["invoice_checks"] }) {
  return (
    <div
      role="status"
      className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm print:hidden"
    >
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-4 text-warning-foreground" aria-hidden />
        Before you send this invoice
      </p>
      <ul className="mt-1 list-disc space-y-1 pl-6 text-muted-foreground">
        {checks.map((check) => (
          <li key={check.code}>{check.message}</li>
        ))}
      </ul>
    </div>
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
      <TableCell colSpan={3} className="hidden sm:table-cell print:table-cell" />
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

const cancelSchema = z.object({
  reason: z.string().trim().min(3, msg("errors.reasonRequired")).max(300),
});

function CancelSaleDialog({
  sale,
  onCancelled,
}: {
  sale: Sale;
  onCancelled: (sale: Sale) => void;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useT();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof cancelSchema>>({
    resolver: zodResolver(cancelSchema),
    defaultValues: { reason: "" },
  });

  const onSubmit = handleSubmit(async ({ reason }) => {
    try {
      const updated = await saleService.cancel(sale.id, reason);
      toast.success(t("sales.detail.cancelledToast", { number: sale.display_number }));
      setOpen(false);
      onCancelled(updated);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t("sales.detail.cancelFailed"));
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
        <Button variant="outline" className="text-destructive hover:text-destructive">
          <Ban /> {t("sales.detail.cancelSale")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {t("sales.detail.cancelTitle", { number: sale.display_number })}
            </DialogTitle>
            <DialogDescription>{t("sales.detail.cancelDescription")}</DialogDescription>
          </DialogHeader>
          <FormField
            id="cancel-reason"
            label={t("common.reason")}
            required
            error={errors.reason?.message}
          >
            <Textarea
              id="cancel-reason"
              rows={2}
              placeholder={t("sales.detail.cancelPlaceholder")}
              {...fieldAria("cancel-reason", errors.reason?.message)}
              {...register("reason")}
            />
          </FormField>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {t("sales.detail.cancelSale")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BackLink() {
  const { t } = useT();
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground print:hidden">
      <Link href="/sales">
        <ArrowLeft /> {t("sales.detail.back")}
      </Link>
    </Button>
  );
}

export function SaleDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading sale">
      <Skeleton className="h-6 w-20" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-24" />
      <Skeleton className="h-64" />
    </div>
  );
}
