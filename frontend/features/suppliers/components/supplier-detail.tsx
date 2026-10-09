"use client";

import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  FileText,
  History,
  IndianRupee,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
} from "lucide-react";
import Link from "next/link";
import { use, useCallback, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PaginationControls } from "@/components/common/pagination-controls";
import { StatCard } from "@/components/common/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { describeActivity, formatActivityTime } from "@/features/activity/describe";
import { useSession } from "@/features/auth/session-provider";
import { SaleStatusBadge } from "@/features/sales/components/sale-status-badge";
import { SupplierFormDialog } from "@/features/suppliers/components/supplier-form-dialog";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { purchaseService, supplierService } from "@/services/purchase-service";
import type { Supplier } from "@/types/purchase";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";
import { formatPhone, telHref, whatsappHref } from "@/utils/phone";

const inr = (value: string) => formatINR(moneyToNumber(value));

export function SupplierDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();

  const fetchSupplier = useCallback((signal: AbortSignal) => supplierService.get(id, signal), [id]);
  const fetchTotals = useCallback(
    (signal: AbortSignal) => supplierService.totals(id, signal),
    [id],
  );
  const fetchActivity = useCallback(
    (signal: AbortSignal) => supplierService.activity(id, signal),
    [id],
  );
  const resource = useApiResource(fetchSupplier);
  const totals = useApiResource(fetchTotals);
  const activity = useApiResource(fetchActivity);
  const [override, setOverride] = useState<Supplier | null>(null);
  const supplier = override?.id === id ? override : resource.data;

  const onChanged = (updated: Supplier) => {
    setOverride(updated);
    activity.reload();
  };

  if (resource.error) {
    const notFound = resource.error instanceof ApiError && resource.error.status === 404;
    return (
      <div className="space-y-4">
        <BackLink />
        {notFound ? (
          <EmptyState title="Supplier not found" />
        ) : (
          <ErrorState onRetry={resource.reload} />
        )}
      </div>
    );
  }
  if (!supplier) return <SupplierDetailSkeleton />;

  const whatsapp = supplier.phone ? whatsappHref(supplier.phone) : null;

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand-navy">
              {supplier.name}
            </h1>
            {supplier.is_archived ? <Badge variant="outline">Archived</Badge> : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Supplier since {formatDate(supplier.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can("purchases:manage") && !supplier.is_archived ? (
            <Button asChild>
              <Link href={`/purchases/new?supplier=${supplier.id}`}>
                <Plus /> Record a bill
              </Link>
            </Button>
          ) : null}
          {can("suppliers:manage") ? (
            <>
              <SupplierFormDialog
                supplier={supplier}
                onSaved={onChanged}
                trigger={
                  <Button variant="outline">
                    <Pencil /> Edit
                  </Button>
                }
              />
              <ArchiveButton supplier={supplier} onChanged={onChanged} />
            </>
          ) : null}
        </div>
      </div>

      {supplier.phone ? (
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button asChild variant="secondary">
            <a href={telHref(supplier.phone)}>
              <Phone /> Call
            </a>
          </Button>
          {whatsapp ? (
            <Button asChild variant="secondary">
              <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                <MessageCircle /> WhatsApp
              </a>
            </Button>
          ) : null}
        </div>
      ) : null}

      {can("purchases:view") ? (
        totals.data ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="You owe"
              value={inr(totals.data.balance_due)}
              icon={IndianRupee}
              tone={moneyToNumber(totals.data.balance_due) ? "warning" : "default"}
            />
            <StatCard
              label="Overdue"
              value={inr(totals.data.overdue)}
              icon={AlertTriangle}
              tone={moneyToNumber(totals.data.overdue) ? "danger" : "default"}
            />
            <StatCard
              label="Bought (all time)"
              value={inr(totals.data.purchased)}
              icon={ReceiptText}
              hint={`${totals.data.bills} bill${totals.data.bills === 1 ? "" : "s"} · ${inr(totals.data.paid)} paid`}
            />
          </div>
        ) : totals.error ? null : (
          <Skeleton className="h-24" />
        )
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-brand-navy">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <Detail label="Phone" value={formatPhone(supplier.phone)} />
              <Detail label="Email" value={supplier.email} />
              <Detail
                label="Address"
                value={[supplier.address, supplier.city, supplier.state].filter(Boolean).join(", ")}
              />
              <Detail label="GSTIN" value={supplier.gstin} />
            </dl>
            {supplier.notes ? (
              <div className="mt-4 rounded-lg bg-brand-tint p-3 text-sm whitespace-pre-line text-brand-navy">
                {supplier.notes}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:col-span-2">
          {can("purchases:view") ? <SupplierBills supplierId={supplier.id} /> : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-brand-navy">Activity</CardTitle>
            </CardHeader>
            <CardContent>
              {activity.error ? (
                <ErrorState onRetry={activity.reload} />
              ) : !activity.data ? (
                <Skeleton className="h-16" />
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
      </div>
    </div>
  );
}

function SupplierBills({ supplierId }: { supplierId: string }) {
  const [page, setPage] = useState(1);
  const fetchBills = useCallback(
    (signal: AbortSignal) =>
      purchaseService.list({ supplier_id: supplierId, status: "all", page, page_size: 10 }, signal),
    [supplierId, page],
  );
  const bills = useApiResource(fetchBills);
  const rows = bills.data?.data ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Bills</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {bills.error ? (
          <ErrorState onRetry={bills.reload} />
        ) : !bills.data ? (
          <Skeleton className="h-16" />
        ) : rows.length === 0 ? (
          <EmptyState icon={FileText} title="No bills from this supplier yet" />
        ) : (
          <>
            <ul className="divide-y">
              {rows.map((bill) => (
                <li key={bill.id}>
                  <Link
                    href={`/purchases/${bill.id}`}
                    className="flex items-center justify-between gap-3 py-3 text-sm hover:bg-accent/40"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-brand-navy">
                        {bill.display_number}
                        {bill.bill_number ? (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · Bill {bill.bill_number}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">{formatDate(bill.bill_date)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <SaleStatusBadge
                        status={bill.status}
                        paymentStatus={bill.payment_status}
                        overdue={bill.is_overdue}
                      />
                      <span className="font-medium tabular-nums">{inr(bill.total)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <PaginationControls
              pagination={bills.data.pagination}
              onPageChange={setPage}
              itemLabel="bills"
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ArchiveButton({
  supplier,
  onChanged,
}: {
  supplier: Supplier;
  onChanged: (supplier: Supplier) => void;
}) {
  const run = async (action: () => Promise<Supplier>, message: string) => {
    try {
      onChanged(await action());
      toast.success(message);
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : "Something went wrong. Please try again.",
      );
    }
  };

  if (supplier.is_archived) {
    return (
      <Button
        variant="outline"
        onClick={() => void run(() => supplierService.restore(supplier.id), "Supplier restored")}
      >
        <ArchiveRestore /> Restore
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline">
          <Archive /> Archive
        </Button>
      }
      title={`Archive ${supplier.name}?`}
      description="They'll be hidden from your supplier list and can't be picked for new bills. Their bills and payments are kept, and you can restore them any time."
      confirmLabel="Archive"
      onConfirm={() => run(() => supplierService.archive(supplier.id), "Supplier archived")}
    />
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{value || "—"}</dd>
    </div>
  );
}

function BackLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
      <Link href="/suppliers">
        <ArrowLeft /> Suppliers
      </Link>
    </Button>
  );
}

export function SupplierDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading supplier">
      <Skeleton className="h-6 w-24" />
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-48" />
        <Skeleton className="h-48 lg:col-span-2" />
      </div>
    </div>
  );
}
