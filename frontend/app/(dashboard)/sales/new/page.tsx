import type { Metadata } from "next";
import { Suspense } from "react";

import { FormSkeleton, NewSalePage } from "@/features/sales/components/sale-form-pages";

export const metadata: Metadata = { title: "New sale" };

// Reads ?customer= from the URL, which isn't known at build time.
export default function Page() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <NewSalePage />
    </Suspense>
  );
}
