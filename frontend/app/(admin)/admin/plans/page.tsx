import type { Metadata } from "next";

import { PlansView } from "@/features/admin/components/plans-view";

export const metadata: Metadata = { title: "Plans" };

export default function AdminPlansPage() {
  return <PlansView />;
}
