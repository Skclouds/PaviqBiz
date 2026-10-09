import type { Metadata } from "next";
import { Suspense } from "react";

import {
  EditPurchasePage,
  PurchaseFormSkeleton,
} from "@/features/purchases/components/purchase-form-pages";

export const metadata: Metadata = { title: "Edit purchase" };

export default function Page({ params }: PageProps<"/purchases/[id]/edit">) {
  return (
    <Suspense fallback={<PurchaseFormSkeleton />}>
      <EditPurchasePage params={params} />
    </Suspense>
  );
}
