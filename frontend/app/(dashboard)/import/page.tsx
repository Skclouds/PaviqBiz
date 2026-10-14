import type { Metadata } from "next";
import { Suspense } from "react";

import { ImportView } from "@/features/imports/components/import-view";

export const metadata: Metadata = { title: "Import" };

// ImportView reads ?type= from the URL, which isn't known at build time.
export default function ImportPage() {
  return (
    <Suspense fallback={null}>
      <ImportView />
    </Suspense>
  );
}
