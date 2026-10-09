import type { Metadata } from "next";
import { Suspense } from "react";

import {
  PurchaseDetail,
  PurchaseDetailSkeleton,
} from "@/features/purchases/components/purchase-detail";

export const metadata: Metadata = { title: "Purchase" };

export default function PurchasePage({ params }: PageProps<"/purchases/[id]">) {
  return (
    <Suspense fallback={<PurchaseDetailSkeleton />}>
      <PurchaseDetail params={params} />
    </Suspense>
  );
}
