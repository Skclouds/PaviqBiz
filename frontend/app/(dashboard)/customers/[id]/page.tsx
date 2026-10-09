import type { Metadata } from "next";
import { Suspense } from "react";

import {
  CustomerDetail,
  CustomerDetailSkeleton,
} from "@/features/customers/components/customer-detail";

export const metadata: Metadata = { title: "Customer" };

// The id is only known per request, so param access sits behind a Suspense boundary.
export default function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  return (
    <Suspense fallback={<CustomerDetailSkeleton />}>
      <CustomerDetail params={params} />
    </Suspense>
  );
}
