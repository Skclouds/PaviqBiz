import type { Metadata } from "next";
import { Suspense } from "react";

import {
  CustomersPageSkeleton,
  CustomersView,
} from "@/features/customers/components/customers-view";

export const metadata: Metadata = { title: "Customers" };

// CustomersView reads the URL's search params, which aren't known at build time.
export default function CustomersPage() {
  return (
    <Suspense fallback={<CustomersPageSkeleton />}>
      <CustomersView />
    </Suspense>
  );
}
