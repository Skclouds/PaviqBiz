import type { Metadata } from "next";

import { BusinessesView } from "@/features/admin/components/businesses-view";

export const metadata: Metadata = { title: "Businesses" };

export default function AdminHomePage() {
  return <BusinessesView />;
}
