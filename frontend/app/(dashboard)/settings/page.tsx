import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsView } from "@/features/organization/components/settings-view";

export const metadata: Metadata = { title: "Settings" };

// Reads ?tab= from the URL, which isn't known at build time.
export default function SettingsPage() {
  return (
    <Suspense>
      <SettingsView />
    </Suspense>
  );
}
