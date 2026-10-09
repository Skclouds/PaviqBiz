"use client";

import { ScrollText } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AUDIT_LABEL } from "@/features/admin/labels";
import { formatActivityTime } from "@/features/activity/describe";
import { useApiResource } from "@/hooks/use-api-resource";
import { adminService } from "@/services/admin-service";
import type { AuditEntry } from "@/types/admin";

const fetchAll = (signal: AbortSignal) => adminService.audit(undefined, signal);

/** Short, readable summary of an entry's details (never secrets: the server stores none). */
function summarise(details: AuditEntry["details"]): string {
  if (!details) return "";
  const parts: string[] = [];
  for (const key of ["plan", "cycle", "amount", "days", "reference", "role", "reason", "note"]) {
    const value = details[key];
    if (value !== undefined && value !== null && value !== "")
      parts.push(`${key}: ${String(value)}`);
  }
  return parts.join(" · ");
}

export function AuditList({
  entries,
  error,
  onRetry,
  compact = false,
}: {
  entries: AuditEntry[] | undefined;
  error: unknown;
  onRetry: () => void;
  compact?: boolean;
}) {
  if (error) return <ErrorState onRetry={onRetry} />;
  if (!entries) return <Skeleton className="h-32" />;
  if (entries.length === 0) {
    return <EmptyState icon={ScrollText} title="Nothing recorded yet" />;
  }
  return (
    <ul className="divide-y text-sm">
      {entries.map((e) => (
        <li key={e.id} className="flex flex-col gap-0.5 py-2.5">
          <p>
            <span className="font-medium">{AUDIT_LABEL[e.action] ?? e.action}</span>
            {!compact && e.organization_id ? (
              <>
                {" · "}
                <Link
                  className="text-brand-blue hover:underline"
                  href={`/admin/businesses/${e.organization_id}`}
                >
                  {e.organization_name ?? "business"}
                </Link>
              </>
            ) : null}
          </p>
          <p className="text-muted-foreground">
            {e.admin_name ?? "Command line"} · {formatActivityTime(e.created_at)}
            {e.ip_address ? ` · ${e.ip_address}` : ""}
          </p>
          {summarise(e.details) ? (
            <p className="text-muted-foreground">{summarise(e.details)}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function AuditView() {
  const audit = useApiResource(fetchAll);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand-navy">Audit log</h1>
        <p className="text-sm text-muted-foreground">
          Everything platform staff have changed, newest first (latest 100).
        </p>
      </div>
      <Card>
        <CardContent>
          <AuditList entries={audit.data} error={audit.error} onRetry={audit.reload} />
        </CardContent>
      </Card>
    </div>
  );
}
