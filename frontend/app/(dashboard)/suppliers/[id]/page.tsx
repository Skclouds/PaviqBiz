import type { Metadata } from "next";
import { Suspense } from "react";

import {
  SupplierDetail,
  SupplierDetailSkeleton,
} from "@/features/suppliers/components/supplier-detail";

export const metadata: Metadata = { title: "Supplier" };

export default function SupplierPage({ params }: PageProps<"/suppliers/[id]">) {
  return (
    <Suspense fallback={<SupplierDetailSkeleton />}>
      <SupplierDetail params={params} />
    </Suspense>
  );
}
