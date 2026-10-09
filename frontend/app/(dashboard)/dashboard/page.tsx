import type { Metadata } from "next";
import { Suspense } from "react";

import {
  DashboardOverview,
  DashboardSkeleton,
} from "@/features/dashboard/components/dashboard-overview";

export const metadata: Metadata = { title: "Dashboard" };

// Reads ?period=week, which isn't known at build time.
export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardOverview />
    </Suspense>
  );
}
