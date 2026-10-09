import type { Metadata } from "next";
import { Suspense } from "react";

import {
  NewPurchasePage,
  PurchaseFormSkeleton,
} from "@/features/purchases/components/purchase-form-pages";

export const metadata: Metadata = { title: "Record a purchase" };

// Reads ?supplier= from the URL, which isn't known at build time.
export default function Page() {
  return (
    <Suspense fallback={<PurchaseFormSkeleton />}>
      <NewPurchasePage />
    </Suspense>
  );
}
