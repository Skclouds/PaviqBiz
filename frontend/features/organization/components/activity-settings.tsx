"use client";

import { History } from "lucide-react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiResource } from "@/hooks/use-api-resource";
import { organizationService } from "@/services/organization-service";
import { describeActivity, formatActivityTime } from "@/features/activity/describe";

export function ActivitySettings() {
  const { data, error, loading, reload } = useApiResource(organizationService.activity);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-brand-navy">Recent activity</CardTitle>
        <CardDescription>The last 50 important actions in this business.</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState onRetry={reload} />
        ) : loading && !data ? (
          <div className="grid gap-2">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : !data?.length ? (
          <EmptyState icon={History} title="No activity yet" />
        ) : (
          <ol className="divide-y">
            {data.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <span>{describeActivity(entry)}</span>
                <time
                  dateTime={entry.created_at}
                  className="shrink-0 text-xs text-muted-foreground tabular-nums"
                >
                  {formatActivityTime(entry.created_at)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
