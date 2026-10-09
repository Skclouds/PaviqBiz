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
import { useSession } from "@/features/auth/session-provider";
import { PurchaseForm } from "@/features/purchases/components/purchase-form";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { purchaseService, supplierService } from "@/services/purchase-service";
import { moneyToNumber } from "@/utils/money";

function NotAllowed() {
  return (
    <EmptyState
      title="Only an owner can record purchase bills"
      description="Ask the business owner to record this bill."
    />
  );
}

/** /purchases/new — optionally ?supplier=<id> to pre-select the supplier. */
export function NewPurchasePage() {
  const { can } = useSession();
  const supplierId = useSearchParams().get("supplier");
  const fetchSupplier = useCallback(
    (signal: AbortSignal) =>
      supplierId ? supplierService.get(supplierId, signal) : Promise.resolve(null),
    [supplierId],
  );
  const supplier = useApiResource(fetchSupplier);

  if (!can("purchases:manage")) return <NotAllowed />;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Record a purchase bill"
        description="Enter the supplier's bill as printed. Rates are before GST."
      />
      {supplier.loading ? (
        <PurchaseFormSkeleton />
      ) : (
        <PurchaseForm
          initialSupplier={
            supplier.data && !supplier.data.is_archived
              ? { id: supplier.data.id, label: supplier.data.name }
              : null
          }
        />
      )}
    </div>
  );
}

/** /purchases/[id]/edit */
export function EditPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const fetchPurchase = useCallback((signal: AbortSignal) => purchaseService.get(id, signal), [id]);
  const { data: purchase, error, reload } = useApiResource(fetchPurchase);

  const back = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
      <Link href={`/purchases/${id}`}>
        <ArrowLeft /> Back to bill
      </Link>
    </Button>
  );

  if (!can("purchases:manage")) return <NotAllowed />;
  if (error) {
    return (
      <div className="space-y-4">
        {back}
        {error instanceof ApiError && error.status === 404 ? (
          <EmptyState title="Purchase bill not found" />
        ) : (
          <ErrorState onRetry={reload} />
        )}
      </div>
    );
  }
  if (!purchase) return <PurchaseFormSkeleton />;

  const locked = purchase.status === "CANCELLED" || moneyToNumber(purchase.amount_paid) > 0;
  return (
    <div className="space-y-6">
      {back}
      <PageHeader title={`Edit purchase ${purchase.display_number}`} />
      {locked ? (
        <EmptyState
          title="This bill can't be edited"
          description={
            purchase.status === "CANCELLED"
              ? "It has been cancelled."
              : "It has payments recorded against it. Void them first."
          }
        />
      ) : (
        <PurchaseForm purchase={purchase} />
      )}
    </div>
  );
}

export function PurchaseFormSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-label="Loading">
      <Skeleton className="h-24" />
      <Skeleton className="h-48" />
      <Skeleton className="h-24" />
    </div>
  );
}
