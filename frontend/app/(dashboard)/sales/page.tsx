import type { Metadata } from "next";
import { Suspense } from "react";

import { SalesPageContent } from "@/features/sales/components/sales-view";

export const metadata: Metadata = { title: "Sales" };

// Reads ?view=due, which isn't known at build time.
export default function SalesPage() {
  return (
    <Suspense>
      <SalesPageContent />
    </Suspense>
  );
}
