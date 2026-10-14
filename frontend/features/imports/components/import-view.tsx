"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import { useApiResource } from "@/hooks/use-api-resource";
import { useT, type Key, type TFunction } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/services/api-client";
import { MAX_IMPORT_BYTES, importService } from "@/services/import-service";
import type {
  ImportPath,
  ImportPreview,
  ImportResult,
  ImportRow,
  ImportRowStatus,
} from "@/types/data-import";
import { formatDate } from "@/utils/format";

/** Columns of the template, in order, with the translated "what to write" hint. */
const GUIDE: Record<ImportPath, { field: string; required?: boolean; hint: Key }[]> = {
  customers: [
    { field: "name", required: true, hint: "imports.hint.customerName" },
    { field: "phone", hint: "imports.hint.phone" },
    { field: "email", hint: "imports.hint.optional" },
    { field: "gstin", hint: "imports.hint.gstin" },
    { field: "address", hint: "imports.hint.optional" },
    { field: "city", hint: "imports.hint.optional" },
    { field: "state", hint: "imports.hint.optional" },
    { field: "notes", hint: "imports.hint.optional" },
  ],
  products: [
    { field: "name", required: true, hint: "imports.hint.productName" },
    { field: "kind", hint: "imports.hint.kind" },
    { field: "sku", hint: "imports.hint.sku" },
    { field: "unit", hint: "imports.hint.unit" },
    { field: "price", required: true, hint: "imports.hint.price" },
    { field: "tax_rate", hint: "imports.hint.taxRate" },
    { field: "hsn_code", hint: "imports.hint.optional" },
    { field: "track_stock", hint: "imports.hint.trackStock" },
    { field: "opening_stock", hint: "imports.hint.openingStock" },
    { field: "reorder_level", hint: "imports.hint.optional" },
    { field: "cost_price", hint: "imports.hint.costPrice" },
    { field: "description", hint: "imports.hint.optional" },
  ],
};

const FIELD_KEYS: Record<string, Key> = {
  name: "imports.field.name",
  phone: "imports.field.phone",
  email: "imports.field.email",
  gstin: "imports.field.gstin",
  address: "imports.field.address",
  city: "imports.field.city",
  state: "imports.field.state",
  notes: "imports.field.notes",
  kind: "imports.field.kind",
  sku: "imports.field.sku",
  unit: "imports.field.unit",
  price: "imports.field.price",
  tax_rate: "imports.field.taxRate",
  hsn_code: "imports.field.hsn",
  track_stock: "imports.field.trackStock",
  opening_stock: "imports.field.openingStock",
  reorder_level: "imports.field.reorderLevel",
  cost_price: "imports.field.costPrice",
  description: "imports.field.description",
};

/** Columns shown in the preview table, after the row number and status. */
const PREVIEW_FIELDS: Record<ImportPath, string[]> = {
  customers: ["name", "phone", "city"],
  products: ["name", "sku", "price", "opening_stock"],
};

const STATUS_KEYS: Record<ImportRowStatus, Key> = {
  ready: "imports.status.ready",
  duplicate: "imports.status.duplicate",
  error: "imports.status.error",
};

export function fieldLabel(t: TFunction, field: string): string {
  const key = FIELD_KEYS[field];
  return key ? t(key) : field;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const details = Array.isArray(error.details) ? error.details : [];
    const first = details[0] as { message?: unknown } | undefined;
    return typeof first?.message === "string" ? first.message : error.message;
  }
  return GENERIC_ERROR_MESSAGE;
}

type Filter = "all" | ImportRowStatus;

export function ImportView() {
  const { can } = useSession();
  const { t } = useT();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const allowed = useMemo(() => {
    const kinds: ImportPath[] = [];
    if (can("customers:create")) kinds.push("customers");
    if (can("products:manage")) kinds.push("products");
    return kinds;
  }, [can]);
  const requested = searchParams.get("type") === "products" ? "products" : "customers";
  const kind: ImportPath | undefined = allowed.includes(requested) ? requested : allowed[0];

  if (!kind) {
    return (
      <div className="space-y-6">
        <PageHeader title={t("imports.title")} />
        <EmptyState icon={FileSpreadsheet} title={t("imports.noPermission")} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={kind === "customers" ? t("imports.titleCustomers") : t("imports.titleProducts")}
        description={t("imports.description")}
      />
      {allowed.length > 1 ? (
        <Tabs
          value={kind}
          onValueChange={(value) => router.replace(`${pathname}?type=${value}`, { scroll: false })}
        >
          <TabsList>
            <TabsTrigger value="customers">{t("nav.customers")}</TabsTrigger>
            <TabsTrigger value="products">{t("nav.products")}</TabsTrigger>
          </TabsList>
        </Tabs>
      ) : null}
      {/* Remount on kind change so a preview never carries over to the other list. */}
      <ImportFlow key={kind} kind={kind} />
    </div>
  );
}

function ImportFlow({ kind }: { kind: ImportPath }) {
  const { t } = useT();
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const fetchHistory = useCallback(
    (signal: AbortSignal) => importService.history(kind, signal),
    [kind],
  );
  const history = useApiResource(fetchHistory);

  const reset = () => {
    setFile(null);
    setFileError(null);
    setPreview(null);
    setResult(null);
  };

  const chooseFile = (chosen: File | null) => {
    setPreview(null);
    setResult(null);
    setFileError(null);
    if (chosen && chosen.size > MAX_IMPORT_BYTES) {
      setFile(null);
      setFileError(t("imports.tooLarge"));
      return;
    }
    setFile(chosen);
  };

  const check = async () => {
    if (!file) return;
    setChecking(true);
    setFileError(null);
    try {
      setPreview(await importService.preview(kind, file));
      history.reload();
    } catch (error) {
      setFileError(errorMessage(error));
    } finally {
      setChecking(false);
    }
  };

  const commit = async () => {
    if (!preview) return;
    try {
      const done = await importService.commit(preview.id);
      setResult(done);
      setPreview(null);
      toast.success(t("imports.added", { count: done.created_count }));
      history.reload();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const downloadTemplate = async () => {
    try {
      await importService.downloadTemplate(kind);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="space-y-6">
      {result ? (
        <ResultCard kind={kind} result={result} onAgain={reset} />
      ) : preview ? (
        <PreviewCard
          kind={kind}
          preview={preview}
          onImport={() => setConfirmOpen(true)}
          onAnother={reset}
        />
      ) : (
        <>
          <Card className="space-y-4 p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <h2 className="font-semibold">{t("imports.step1")}</h2>
                <p className="text-sm text-muted-foreground">{t("imports.step1Help")}</p>
              </div>
              <Button variant="outline" onClick={downloadTemplate}>
                <Download /> {t("imports.template")}
              </Button>
            </div>
            <ColumnGuide kind={kind} />
            <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">
              {kind === "customers" ? t("imports.noteCustomers") : t("imports.noteProducts")}
            </p>
          </Card>

          <Card className="space-y-4 p-5">
            <div className="space-y-1">
              <h2 className="font-semibold">{t("imports.step2")}</h2>
              <p className="text-sm text-muted-foreground">{t("imports.step2Help")}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <label htmlFor={inputId} className="sr-only">
                {t("imports.chooseFile")}
              </label>
              <input
                id={inputId}
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm file:font-medium sm:max-w-md"
              />
              <Button onClick={check} disabled={!file || checking}>
                <Upload /> {checking ? t("imports.checking") : t("imports.check")}
              </Button>
            </div>
            {fileError ? (
              <p role="alert" className="text-sm text-destructive">
                {fileError}
              </p>
            ) : null}
          </Card>
        </>
      )}

      <HistoryCard history={history.data} />

      {preview ? (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={t("imports.confirmTitle")}
          description={t(
            kind === "customers" ? "imports.confirmCustomers" : "imports.confirmProducts",
            { count: preview.ready_rows },
          )}
          confirmLabel={t("imports.confirm")}
          cancelLabel={t("common.cancel")}
          onConfirm={commit}
        />
      ) : null}
    </div>
  );
}

function ColumnGuide({ kind }: { kind: ImportPath }) {
  const { t } = useT();
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("imports.column")}</TableHead>
            <TableHead>{t("imports.whatToWrite")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {GUIDE[kind].map((column) => (
            <TableRow key={column.field}>
              <TableCell className="font-medium whitespace-nowrap">
                {fieldLabel(t, column.field)}
                {column.required ? (
                  <span className="ml-1 text-destructive" aria-label={t("imports.required")}>
                    *
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">{t(column.hint)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function PreviewCard({
  kind,
  preview,
  onImport,
  onAnother,
}: {
  kind: ImportPath;
  preview: ImportPreview;
  onImport: () => void;
  onAnother: () => void;
}) {
  const { t } = useT();
  const [filter, setFilter] = useState<Filter>(preview.error_rows > 0 ? "error" : "all");
  const rows = preview.rows.filter((row) => filter === "all" || row.status === filter);
  const ignored = preview.columns.filter((c) => c.field === null).map((c) => c.header);

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="font-semibold">{t("imports.step3")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("imports.summary", {
              file: preview.filename,
              total: preview.total_rows,
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onAnother}>
            <RotateCcw /> {t("imports.another")}
          </Button>
          <Button onClick={onImport} disabled={preview.ready_rows === 0}>
            <CheckCircle2 />
            {t(kind === "customers" ? "imports.importCustomers" : "imports.importProducts", {
              count: preview.ready_rows,
            })}
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <Count label={t("imports.status.ready")} value={preview.ready_rows} tone="ready" />
        <Count
          label={t("imports.status.duplicate")}
          value={preview.duplicate_rows}
          tone="duplicate"
        />
        <Count label={t("imports.status.error")} value={preview.error_rows} tone="error" />
      </div>

      {preview.previously_imported_at ? (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("imports.sameFile", { date: formatDate(preview.previously_imported_at) })}
        </p>
      ) : null}
      {ignored.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("imports.ignoredColumns", { columns: ignored.join(", ") })}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">{t("imports.skipHelp")}</p>

      <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
        <TabsList>
          <TabsTrigger value="all">{t("imports.filter.all")}</TabsTrigger>
          <TabsTrigger value="ready">{t("imports.status.ready")}</TabsTrigger>
          <TabsTrigger value="duplicate">{t("imports.status.duplicate")}</TabsTrigger>
          <TabsTrigger value="error">{t("imports.status.error")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t("imports.noRows")}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">{t("imports.row")}</TableHead>
                <TableHead>{t("imports.statusLabel")}</TableHead>
                {PREVIEW_FIELDS[kind].map((field) => (
                  <TableHead key={field}>{fieldLabel(t, field)}</TableHead>
                ))}
                <TableHead>{t("imports.problem")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, 500).map((row) => (
                <PreviewRow key={row.row} kind={kind} row={row} />
              ))}
            </TableBody>
          </Table>
          {rows.length > 500 ? (
            <p className="pt-3 text-sm text-muted-foreground">
              {t("imports.firstRows", { shown: 500, total: rows.length })}
            </p>
          ) : null}
        </div>
      )}
    </Card>
  );
}

function PreviewRow({ kind, row }: { kind: ImportPath; row: ImportRow }) {
  const { t } = useT();
  const problem =
    row.status === "error"
      ? row.errors.map((e) => `${fieldLabel(t, e.field)}: ${e.message}`).join(" · ")
      : row.note;
  return (
    <TableRow>
      <TableCell className="text-muted-foreground tabular-nums">{row.row}</TableCell>
      <TableCell>
        <StatusBadge status={row.status} />
      </TableCell>
      {PREVIEW_FIELDS[kind].map((field) => (
        <TableCell key={field} className="max-w-48 truncate">
          {row.values[field] || <span className="text-muted-foreground">—</span>}
        </TableCell>
      ))}
      <TableCell
        className={cn(
          "min-w-56 text-sm",
          row.status === "error" ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {problem}
      </TableCell>
    </TableRow>
  );
}

function StatusBadge({ status }: { status: ImportRowStatus }) {
  const { t } = useT();
  return (
    <Badge
      variant="outline"
      className={cn(
        status === "ready" && "border-emerald-200 bg-emerald-50 text-emerald-800",
        status === "duplicate" && "border-amber-200 bg-amber-50 text-amber-900",
        status === "error" && "border-red-200 bg-red-50 text-red-800",
      )}
    >
      {t(STATUS_KEYS[status])}
    </Badge>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: ImportRowStatus }) {
  return (
    <div
      className={cn(
        "rounded-lg border p-3",
        tone === "ready" && "border-emerald-200 bg-emerald-50/60",
        tone === "duplicate" && "border-amber-200 bg-amber-50/60",
        tone === "error" && "border-red-200 bg-red-50/60",
      )}
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function ResultCard({
  kind,
  result,
  onAgain,
}: {
  kind: ImportPath;
  result: ImportResult;
  onAgain: () => void;
}) {
  const { t } = useT();
  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-emerald-600" aria-hidden />
        <div className="space-y-1">
          <h2 className="font-semibold">{t("imports.added", { count: result.created_count })}</h2>
          <p className="text-sm text-muted-foreground">
            {t("imports.resultSkipped", {
              duplicates: result.skipped_duplicates,
              errors: result.skipped_errors,
            })}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href={kind === "customers" ? "/customers" : "/products"}>
            {kind === "customers" ? t("imports.viewCustomers") : t("imports.viewProducts")}
          </Link>
        </Button>
        <Button variant="outline" onClick={onAgain}>
          {t("imports.another")}
        </Button>
      </div>
    </Card>
  );
}

function HistoryCard({ history }: { history: ImportPreviewHistory | undefined }) {
  const { t } = useT();
  const done = (history ?? []).filter((entry) => entry.status === "COMMITTED");
  if (done.length === 0) return null;
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">{t("imports.history")}</h2>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("imports.date")}</TableHead>
              <TableHead>{t("imports.file")}</TableHead>
              <TableHead className="text-right">{t("imports.addedCol")}</TableHead>
              <TableHead className="text-right">{t("imports.skippedCol")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {done.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="whitespace-nowrap">
                  {formatDate(entry.committed_at)}
                </TableCell>
                <TableCell className="max-w-64 truncate">{entry.filename}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {entry.created_count ?? 0}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {entry.duplicate_rows + entry.error_rows}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}

type ImportPreviewHistory = Awaited<ReturnType<typeof importService.history>>;
