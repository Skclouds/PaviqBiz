import { AlertTriangle } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { InventorySummary } from "@/types/inventory";

/** Dashboard nudge, shown only while something is at or below its alert level. */
export function LowStockBanner({ summary }: { summary: InventorySummary }) {
  const { low_stock: low, out_of_stock: out } = summary;
  if (!low) return null;

  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center"
    >
      <AlertTriangle className="size-5 shrink-0 text-warning-foreground" aria-hidden />
      <p className="flex-1 text-sm">
        <span className="font-medium">
          {low} product{low === 1 ? " is" : "s are"} running low
        </span>
        {out ? ` (${out} out of stock)` : ""}. Restock soon to avoid missing sales.
      </p>
      <Button asChild size="sm" variant="outline">
        <Link href="/inventory?status=low">View low stock</Link>
      </Button>
    </div>
  );
}
