import type { Metadata } from "next";
import { Suspense } from "react";

import { StatementSkeleton, StatementView } from "@/features/collections/components/statement-view";

export const metadata: Metadata = { title: "Statement of account" };

export default function StatementPage({ params }: PageProps<"/customers/[id]/statement">) {
  return (
    <Suspense fallback={<StatementSkeleton />}>
      <StatementView params={params} />
    </Suspense>
  );
}
