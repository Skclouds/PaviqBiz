"use client";

import { ArrowLeft, Download, Loader2, Printer, Send, Share2 } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  RANGE_PRESETS,
  matchPreset,
  presetRange,
  type RangePreset,
} from "@/features/reports/config";
import { useSession } from "@/features/auth/session-provider";
import { SendMessageDialog } from "@/features/messaging/components/send-message-dialog";
import { useApiResource } from "@/hooks/use-api-resource";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { collectionService } from "@/services/collection-service";
import {
  canShareFiles,
  documentService,
  saveFile,
  shareFile,
  showFile,
} from "@/services/document-service";
import type { Statement } from "@/types/collection";
import { formatDate, formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const inr = (value: string) => formatINR(moneyToNumber(value));
const CUSTOM = "custom";
const noSubscribe = () => () => {};

export function StatementView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [range, setRange] = useState(() => presetRange("this_fy"));
  const fetchStatement = useCallback(
    (signal: AbortSignal) =>
      collectionService.statement(id, { date_from: range.from, date_to: range.to }, signal),
    [id, range],
  );
  const statement = useApiResource(fetchStatement);
  const preset = matchPreset(range.from, range.to);

  const back = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground print:hidden">
      <Link href={`/customers/${id}`}>
        <ArrowLeft /> Back to customer
      </Link>
    </Button>
  );

  if (statement.error && !(statement.error instanceof ApiError && statement.error.status === 422)) {
    return (
      <div className="space-y-4">
        {back}
        {statement.error instanceof ApiError && statement.error.status === 404 ? (
          <EmptyState title="Customer not found" />
        ) : (
          <ErrorState onRetry={statement.reload} />
        )}
      </div>
    );
  }

  const data = statement.data;
  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-brand-navy">
            Statement of account
          </h1>
          <p className="text-sm text-muted-foreground">
            {data ? data.customer.name : "Loading…"} · {formatDate(range.from)} to{" "}
            {formatDate(range.to)}
          </p>
        </div>
        {data ? <StatementActions statement={data} /> : null}
      </div>

      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="space-y-1">
          <label htmlFor="statement-range" className="text-xs text-muted-foreground">
            Period
          </label>
          <Select
            value={preset ?? CUSTOM}
            onValueChange={(value) => {
              if (value !== CUSTOM) setRange(presetRange(value as RangePreset));
            }}
          >
            <SelectTrigger id="statement-range" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGE_PRESETS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
              <SelectItem value={CUSTOM}>Custom dates</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label htmlFor="statement-from" className="text-xs text-muted-foreground">
            From
          </label>
          <Input
            id="statement-from"
            type="date"
            value={range.from}
            max={range.to}
            onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="statement-to" className="text-xs text-muted-foreground">
            To
          </label>
          <Input
            id="statement-to"
            type="date"
            value={range.to}
            min={range.from}
            onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })}
          />
        </div>
      </div>

      {statement.error ? (
        <p className="text-sm text-destructive" role="alert">
          {statement.error instanceof ApiError ? statement.error.message : "Something went wrong."}
        </p>
      ) : !data ? (
        <Skeleton className="h-72" />
      ) : (
        <div className={cn("space-y-6 transition-opacity", statement.loading && "opacity-60")}>
          <div className="grid gap-3 sm:grid-cols-4">
            <Figure label="Opening balance" value={inr(data.opening_balance)} />
            <Figure label="Billed" value={inr(data.total_billed)} />
            <Figure label="Received" value={inr(data.total_received)} />
            <Figure label="Closing balance" value={inr(data.closing_balance)} strong />
          </div>

          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Date</TableHead>
                  <TableHead>Particulars</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="pr-6 text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="bg-muted/40">
                  <TableCell className="pl-6">{formatDate(data.date_from)}</TableCell>
                  <TableCell className="font-medium">Opening balance</TableCell>
                  <TableCell />
                  <TableCell />
                  <TableCell className="pr-6 text-right tabular-nums">
                    {inr(data.opening_balance)}
                  </TableCell>
                </TableRow>
                {data.entries.map((entry, index) => (
                  <TableRow key={`${entry.kind}-${entry.sale_id}-${index}`}>
                    <TableCell className="pl-6 whitespace-nowrap">
                      {formatDate(entry.date)}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Link
                        href={`/sales/${entry.sale_id}`}
                        className="font-medium text-brand-navy hover:underline print:no-underline"
                      >
                        {entry.reference}
                      </Link>
                      <span className="text-muted-foreground"> · {entry.description}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {entry.debit ? inr(entry.debit) : ""}
                    </TableCell>
                    <TableCell className="text-right text-success tabular-nums">
                      {entry.credit ? inr(entry.credit) : ""}
                    </TableCell>
                    <TableCell className="pr-6 text-right tabular-nums">
                      {inr(entry.balance)}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/40 font-semibold">
                  <TableCell className="pl-6">{formatDate(data.date_to)}</TableCell>
                  <TableCell>Closing balance</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {inr(data.total_billed)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {inr(data.total_received)}
                  </TableCell>
                  <TableCell className="pr-6 text-right tabular-nums">
                    {inr(data.closing_balance)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Card>
          {data.entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sales or payments in this period.</p>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-brand-navy">
                Open invoices as of {formatDate(data.as_of)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.open_invoices.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing is due. All paid up.</p>
              ) : (
                <>
                  <ul className="divide-y text-sm">
                    {data.open_invoices.map((invoice) => (
                      <li key={invoice.sale_id} className="flex justify-between gap-3 py-2">
                        <div>
                          <Link
                            href={`/sales/${invoice.sale_id}`}
                            className="font-medium text-brand-navy hover:underline"
                          >
                            {invoice.invoice_number}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {formatDate(invoice.sale_date)}
                            {invoice.due_date ? ` · due ${formatDate(invoice.due_date)}` : ""}
                            {invoice.days_overdue ? (
                              <span className="text-destructive">
                                {" "}
                                · {invoice.days_overdue} days late
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <span className="font-medium tabular-nums">{inr(invoice.balance)}</span>
                      </li>
                    ))}
                  </ul>
                  <AgeingRow statement={data} />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function AgeingRow({ statement }: { statement: Statement }) {
  const a = statement.ageing;
  const cells: [string, string][] = [
    ["Not yet due", a.not_due],
    ["1–30 days", a.d1_30],
    ["31–60 days", a.d31_60],
    ["61–90 days", a.d61_90],
    ["Over 90 days", a.over_90],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-3 text-sm sm:grid-cols-5">
      {cells.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium tabular-nums">{inr(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Figure({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <Card className="gap-0 py-3">
      <CardContent className="px-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p
          className={cn(
            "text-lg tabular-nums",
            strong ? "font-semibold text-brand-navy" : "font-medium",
          )}
        >
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

type Busy = "download" | "print" | "share" | null;

function StatementActions({ statement }: { statement: Statement }) {
  const { can } = useSession();
  const [busy, setBusy] = useState<Busy>(null);
  const shareable = useSyncExternalStore(noSubscribe, canShareFiles, () => false);

  const run = async (kind: Exclude<Busy, null>) => {
    const tab = kind === "print" ? window.open("", "_blank") : null;
    setBusy(kind);
    try {
      const file = await documentService.statement(
        statement.customer.id,
        statement.date_from,
        statement.date_to,
      );
      if (kind === "download") {
        saveFile(file);
        toast.success("Statement downloaded");
      } else if (kind === "print") {
        showFile(file, tab);
      } else if (await shareFile(file, `Statement for ${statement.customer.name}`)) {
        toast.success("Statement shared");
      }
    } catch (error) {
      tab?.close();
      toast.error(error instanceof ApiError ? error.message : "We couldn't prepare the statement.");
    } finally {
      setBusy(null);
    }
  };
  const icon = (kind: Exclude<Busy, null>, Icon: typeof Download) =>
    busy === kind ? <Loader2 className="animate-spin" /> : <Icon />;

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button onClick={() => void run("download")} disabled={busy !== null}>
        {icon("download", Download)} Download PDF
      </Button>
      <Button variant="outline" onClick={() => void run("print")} disabled={busy !== null}>
        {icon("print", Printer)} Print
      </Button>
      {shareable ? (
        <Button variant="outline" onClick={() => void run("share")} disabled={busy !== null}>
          {icon("share", Share2)} Share
        </Button>
      ) : null}
      {can("messages:send") ? (
        <SendMessageDialog
          target={{
            customer_id: statement.customer.id,
            kind: "STATEMENT",
            date_from: statement.date_from,
            date_to: statement.date_to,
          }}
          customerName={statement.customer.name}
          trigger={
            <Button variant="outline">
              <Send /> Send to customer
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

export function StatementSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading statement">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-72" />
    </div>
  );
}
