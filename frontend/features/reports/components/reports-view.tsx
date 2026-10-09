"use client";

import { Download, FileBarChart, Loader2, Lock, Printer } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { DatePicker } from "@/components/common/date-picker";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import { ReportTable } from "@/features/reports/components/report-table";
import {
  RANGE_PRESETS,
  REPORTS,
  matchPreset,
  presetRange,
  reportDefinition,
  type RangePreset,
} from "@/features/reports/config";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { reportService } from "@/services/report-service";
import type { ReportKind, ReportQuery } from "@/types/report";
import { formatDate, parseDateOnly, toDateOnly } from "@/utils/format";

function validationMessage(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "VALIDATION_ERROR") return null;
  const first = Array.isArray(error.details) ? (error.details[0] as { message?: string }) : null;
  return first?.message ?? error.message;
}

export function ReportsView() {
  const { can } = useSession();
  if (!can("reports:view")) {
    return (
      <div className="space-y-6">
        <PageHeader title="Reports" />
        <EmptyState
          icon={Lock}
          title="Reports are for owners"
          description="They include business-wide money such as expenses and salaries. Ask the owner if you need one."
        />
      </div>
    );
  }
  return <Reports />;
}

/** All choices live in the URL (?report=sales&group=month&from=…&to=…), so a report can be
 * bookmarked or shared with a co-owner. */
function Reports() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { organization } = useSession();
  const requested = reportDefinition(params.get("report"));
  // Purchases and payables also need purchases:view (owners today).
  const definition =
    !requested.permission || organization.permissions.includes(requested.permission)
      ? requested
      : REPORTS[0];
  const fallback = presetRange("this_month");
  const from = parseDateOnly(params.get("from") ?? "") ? params.get("from")! : fallback.from;
  const to = parseDateOnly(params.get("to") ?? "") ? params.get("to")! : fallback.to;
  const group =
    definition.groups.find((g) => g.value === params.get("group"))?.value ??
    definition.groups[0]?.value;
  const preset = matchPreset(from, to);
  const [customOpen, setCustomOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const { kind, usesRange } = definition;
  const query: ReportQuery = usesRange ? { date_from: from, date_to: to, group_by: group } : {};

  const fetchReport = useCallback(
    (signal: AbortSignal) =>
      reportService.get(
        kind,
        usesRange ? { date_from: from, date_to: to, group_by: group } : {},
        signal,
      ),
    [kind, usesRange, from, to, group],
  );
  const report = useApiResource(fetchReport);

  const update = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  const choosePreset = (value: string) => {
    if (value === "custom") {
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    const range = presetRange(value as RangePreset);
    update({ from: range.from, to: range.to });
  };

  const downloadCsv = async () => {
    setDownloading(true);
    try {
      await reportService.downloadCsv(definition.kind, query);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not download the report.");
    } finally {
      setDownloading(false);
    }
  };

  const showCustom = customOpen || preset === null;
  const invalid = validationMessage(report.error);
  const data = report.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Numbers for your accountant, your bank, or your own planning."
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" onClick={() => window.print()} disabled={!data}>
              <Printer /> Print
            </Button>
            <Button onClick={() => void downloadCsv()} disabled={downloading || !data}>
              {downloading ? <Loader2 className="animate-spin" /> : <Download />}
              Download CSV
            </Button>
          </div>
        }
      />

      <div className="space-y-3 print:hidden">
        <Tabs
          value={definition.kind}
          onValueChange={(value) => update({ report: value as ReportKind, group: undefined })}
        >
          <TabsList className="max-w-full justify-start overflow-x-auto">
            {REPORTS.filter(
              (r) => !r.permission || organization.permissions.includes(r.permission),
            ).map((r) => (
              <TabsTrigger key={r.kind} value={r.kind}>
                {r.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          {definition.usesRange ? (
            <>
              <div className="space-y-1">
                <label htmlFor="report-range" className="text-xs text-muted-foreground">
                  Period
                </label>
                <Select
                  value={showCustom ? "custom" : (preset ?? "custom")}
                  onValueChange={choosePreset}
                >
                  <SelectTrigger id="report-range" className="w-full sm:w-52">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RANGE_PRESETS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                    <SelectItem value="custom">Custom dates</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {showCustom ? (
                <div className="grid grid-cols-2 gap-2 sm:w-80">
                  <div className="space-y-1">
                    <label htmlFor="report-from" className="text-xs text-muted-foreground">
                      From
                    </label>
                    <DatePicker
                      id="report-from"
                      value={parseDateOnly(from) ?? undefined}
                      onChange={(date) => date && update({ from: toDateOnly(date) })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="report-to" className="text-xs text-muted-foreground">
                      To
                    </label>
                    <DatePicker
                      id="report-to"
                      value={parseDateOnly(to) ?? undefined}
                      onChange={(date) => date && update({ to: toDateOnly(date) })}
                    />
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
          {definition.groups.length ? (
            <div className="space-y-1">
              <label htmlFor="report-group" className="text-xs text-muted-foreground">
                Show
              </label>
              <Select value={group} onValueChange={(value) => update({ group: value })}>
                <SelectTrigger id="report-group" className="w-full sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {definition.groups.map((g) => (
                    <SelectItem key={g.value} value={g.value}>
                      {g.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      </div>

      {invalid ? (
        <Alert variant="destructive">
          <AlertDescription>{invalid}</AlertDescription>
        </Alert>
      ) : report.error ? (
        <ErrorState onRetry={report.reload} />
      ) : !data ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : (
        <Card className={cn("gap-4 py-5", report.loading && "opacity-60")}>
          <CardHeader className="px-5">
            <CardTitle className="text-brand-navy">{data.title}</CardTitle>
            <CardDescription>
              {data.date_from && data.date_to
                ? `${formatDate(data.date_from)} – ${formatDate(data.date_to)}`
                : definition.description}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            {data.rows.length === 0 ? (
              <EmptyState
                icon={FileBarChart}
                title="Nothing to show for these dates"
                className="mx-5"
              />
            ) : (
              <ReportTable report={data} />
            )}
            {data.notes.length ? (
              <ul className="mt-4 space-y-1 px-5 text-xs text-muted-foreground">
                {data.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function ReportsSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-64" />
      <Skeleton className="h-10 w-full max-w-xl" />
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}
