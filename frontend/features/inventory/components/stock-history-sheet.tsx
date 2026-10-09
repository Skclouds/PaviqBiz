"use client";

import { History } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PaginationControls } from "@/components/common/pagination-controls";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { formatActivityTime } from "@/features/activity/describe";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { inventoryService } from "@/services/inventory-service";
import type { InventoryTransaction, StockMovement } from "@/types/inventory";
import type { Product } from "@/types/sale";
import { formatQuantity } from "@/utils/format";

export const MOVEMENT_LABEL: Record<StockMovement, string> = {
  OPENING: "Opening stock",
  RECEIVED: "Received",
  SALE: "Sold",
  SALE_REVERSAL: "Sale edited / cancelled",
  ADJUSTMENT: "Adjusted",
};

interface StockHistorySheetProps {
  /** null = closed. */
  product: Product | null;
  onClose: () => void;
}

export function StockHistorySheet({ product, onClose }: StockHistorySheetProps) {
  return (
    <Sheet open={product !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        {product ? <StockHistory key={product.id} product={product} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function StockHistory({ product }: { product: Product }) {
  const [page, setPage] = useState(1);
  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      inventoryService.transactions(product.id, { page, page_size: 20 }, signal),
    [product.id, page],
  );
  const ledger = useApiResource(fetchPage);
  const rows = ledger.data?.data ?? [];

  return (
    <>
      <SheetHeader className="border-b">
        <SheetTitle>Stock history</SheetTitle>
        <SheetDescription>
          {product.name} · {formatQuantity(product.stock_quantity, product.unit)} in stock
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 overflow-y-auto p-4">
        {ledger.error ? (
          <ErrorState onRetry={ledger.reload} />
        ) : ledger.loading && !ledger.data ? (
          <div className="grid gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-14 rounded-lg" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={History} title="No stock movements yet" />
        ) : (
          <div className={cn("space-y-4", ledger.loading && "opacity-60")}>
            <ol className="divide-y rounded-xl border">
              {rows.map((row) => (
                <LedgerRow key={row.id} row={row} unit={product.unit} />
              ))}
            </ol>
            {ledger.data ? (
              <PaginationControls
                pagination={ledger.data.pagination}
                onPageChange={setPage}
                itemLabel="movements"
              />
            ) : null}
          </div>
        )}
      </div>
    </>
  );
}

function LedgerRow({ row, unit }: { row: InventoryTransaction; unit: string }) {
  const incoming = !row.quantity.startsWith("-");
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium">{MOVEMENT_LABEL[row.movement]}</p>
        <p className="truncate text-xs text-muted-foreground">
          {row.sale_id && row.reason ? (
            <Link href={`/sales/${row.sale_id}`} className="text-brand-blue hover:underline">
              {row.reason}
            </Link>
          ) : (
            row.reason
          )}
          {row.reason ? " · " : ""}
          {formatActivityTime(row.created_at)}
          {row.created_by_name ? ` · ${row.created_by_name}` : ""}
        </p>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <p className={cn("font-semibold", incoming ? "text-success" : "text-destructive")}>
          {incoming ? "+" : ""}
          {formatQuantity(row.quantity)}
        </p>
        <p className="text-xs text-muted-foreground">= {formatQuantity(row.balance_after, unit)}</p>
      </div>
    </li>
  );
}
