import type { Metadata } from "next";
import { Suspense } from "react";

import { SaleDetail, SaleDetailSkeleton } from "@/features/sales/components/sale-detail";

export const metadata: Metadata = { title: "Sale" };

export default function SalePage({ params }: PageProps<"/sales/[id]">) {
  return (
    <Suspense fallback={<SaleDetailSkeleton />}>
      <SaleDetail params={params} />
    </Suspense>
  );
}
