import type { Metadata } from "next";
import { Suspense } from "react";

import { EditSalePage, FormSkeleton } from "@/features/sales/components/sale-form-pages";

export const metadata: Metadata = { title: "Edit sale" };

export default function Page({ params }: PageProps<"/sales/[id]/edit">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <EditSalePage params={params} />
    </Suspense>
  );
}
