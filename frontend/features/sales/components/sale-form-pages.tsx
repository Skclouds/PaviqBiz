"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { use, useCallback } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SaleForm } from "@/features/sales/components/sale-form";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { customerService } from "@/services/customer-service";
import { saleService } from "@/services/sale-service";
import { useT } from "@/lib/i18n";
import { moneyToNumber } from "@/utils/money";

/** /sales/new — optionally ?customer=<id> to pre-select the customer. */
export function NewSalePage() {
  const customerId = useSearchParams().get("customer");
  const fetchCustomer = useCallback(
    (signal: AbortSignal) =>
      customerId ? customerService.get(customerId, signal) : Promise.resolve(null),
    [customerId],
  );
  const customer = useApiResource(fetchCustomer);
  const { t } = useT();

  return (
    <div className="space-y-6">
      <PageHeader title={t("sales.form.newTitle")} description={t("sales.form.newDescription")} />
      {customer.loading ? (
        <FormSkeleton />
      ) : (
        <SaleForm
          initialCustomer={
            customer.data && !customer.data.is_archived
              ? { id: customer.data.id, label: customer.data.name }
              : null
          }
        />
      )}
    </div>
  );
}

/** /sales/[id]/edit */
export function EditSalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const fetchSale = useCallback((signal: AbortSignal) => saleService.get(id, signal), [id]);
  const { data: sale, error, reload } = useApiResource(fetchSale);

  const back = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
      <Link href={`/sales/${id}`}>
        <ArrowLeft /> Back to sale
      </Link>
    </Button>
  );

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        {error instanceof ApiError && error.status === 404 ? (
          <EmptyState title="Sale not found" />
        ) : (
          <ErrorState onRetry={reload} />
        )}
      </div>
    );
  }
  if (!sale) return <FormSkeleton />;

  const locked = sale.status === "CANCELLED" || moneyToNumber(sale.amount_paid) > 0;
  return (
    <div className="space-y-6">
      {back}
      <PageHeader title={`Edit sale ${sale.display_number}`} />
      {locked ? (
        <EmptyState
          title="This sale can't be edited"
          description={
            sale.status === "CANCELLED"
              ? "It has been cancelled."
              : "It has payments recorded against it."
          }
        />
      ) : (
        <SaleForm sale={sale} />
      )}
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-label="Loading">
      <Skeleton className="h-24" />
      <Skeleton className="h-48" />
      <Skeleton className="h-24" />
    </div>
  );
}
