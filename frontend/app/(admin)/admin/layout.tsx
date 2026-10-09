import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AdminGate } from "@/features/admin/admin-session";
import { AdminShell } from "@/features/admin/components/admin-shell";

export const metadata: Metadata = {
  title: { template: "%s · PaviqBiz admin", default: "PaviqBiz admin" },
  robots: { index: false, follow: false },
};

/** PaviqLabs staff console (Phase 19). Separate from the business app and its roles. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AdminGate>
      <AdminShell>{children}</AdminShell>
    </AdminGate>
  );
}
