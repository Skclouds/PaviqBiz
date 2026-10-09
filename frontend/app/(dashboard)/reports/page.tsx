import type { Metadata } from "next";
import { Suspense } from "react";

import { ReportsSkeleton, ReportsView } from "@/features/reports/components/reports-view";

export const metadata: Metadata = { title: "Reports" };

// The report, dates and grouping live in the URL, which isn't known at build time.
export default function ReportsPage() {
  return (
    <Suspense fallback={<ReportsSkeleton />}>
      <ReportsView />
    </Suspense>
  );
}
