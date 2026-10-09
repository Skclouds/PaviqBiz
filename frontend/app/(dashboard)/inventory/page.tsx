import type { Metadata } from "next";
import { Suspense } from "react";

import {
  InventoryPageSkeleton,
  InventoryView,
} from "@/features/inventory/components/inventory-view";

export const metadata: Metadata = { title: "Inventory" };

// Reads ?status=low (links from low-stock notifications), which isn't known at build time.
export default function InventoryPage() {
  return (
    <Suspense fallback={<InventoryPageSkeleton />}>
      <InventoryView />
    </Suspense>
  );
}
