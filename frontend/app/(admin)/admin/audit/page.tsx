import type { Metadata } from "next";

import { AuditView } from "@/features/admin/components/audit-view";

export const metadata: Metadata = { title: "Audit log" };

export default function AdminAuditPage() {
  return <AuditView />;
}
