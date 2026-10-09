import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { BusinessDetailView } from "@/features/admin/components/business-detail";

export const metadata: Metadata = { title: "Business" };

// The id is only known per request, so param access sits behind a Suspense boundary.
export default function AdminBusinessPage({ params }: PageProps<"/admin/businesses/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <BusinessDetailView params={params} />
    </Suspense>
  );
}
