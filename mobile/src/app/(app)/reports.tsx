import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { Segmented } from "@/components/kit";
import { Button, Card, EmptyState, ErrorState, Heading, LoadingState, Muted, Screen, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { downloadFile, shareCsv } from "@/lib/documents";
import { formatBusinessDate } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useCan, useOrgKey } from "@/lib/permissions";
import { formatCell } from "@/lib/report-format";
import { periodRange, type PeriodKey } from "@/lib/report-periods";
import type { ApiSuccess, Report } from "@/lib/types";
import { colors, font, space } from "@/theme";

type Kind = "summary" | "sales" | "payments" | "expenses" | "dues" | "purchases" | "payables";

/** Group-by choices per report (a subset of what the API offers, chosen for a phone screen). */
const GROUPS: Partial<Record<Kind, string[]>> = {
  sales: ["day", "month", "customer", "product", "gst_rate"],
  payments: ["day", "month", "method", "customer"],
  expenses: ["category", "month", "day", "method"],
  purchases: ["month", "supplier", "gst_rate"],
};
const AS_OF_TODAY: Kind[] = ["dues", "payables"];
const PERIODS: PeriodKey[] = ["month", "last_month", "week", "fy", "last_fy"];

/** The server's reports (same numbers as the website), shown as a table and shareable as CSV. */
export default function Reports() {
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const kinds: Kind[] = [
    "summary",
    "sales",
    "payments",
    "expenses",
    "dues",
    ...(can("purchases:view") ? (["purchases", "payables"] as Kind[]) : []),
  ];
  const [kind, setKind] = useState<Kind>("summary");
  const [period, setPeriod] = useState<PeriodKey>("month");
  const [group, setGroup] = useState<Record<string, string>>({});
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const dated = !AS_OF_TODAY.includes(kind);
  const groups = GROUPS[kind];
  const groupBy = groups ? (group[kind] ?? groups[0]) : undefined;
  const params: Record<string, string> = {
    ...(dated ? periodRange(period) : {}),
    ...(groupBy ? { group_by: groupBy } : {}),
  };
  const report = useQuery({
    queryKey: orgKey("report", kind, params),
    queryFn: ({ signal }) => api.get<ApiSuccess<Report>>(`/reports/${kind}`, { query: params, signal }),
    select: (r) => r.data,
  });

  const exportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const file = await downloadFile(`/reports/${kind}`, `paviqbiz-${kind}.csv`, { ...params, format: "csv" });
      await shareCsv(file, t("rep.export"));
    } catch {
      setExportError(t("rep.exportError"));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Screen onRefresh={<RefreshControl refreshing={report.isRefetching} onRefresh={() => void report.refetch()} />}>
      <Heading>{t("rep.title")}</Heading>
      <Segmented
        label={t("rep.title")}
        value={kind}
        onChange={setKind}
        options={kinds.map((k) => ({ value: k, label: t(`rep.kind.${k}` as MessageKey) }))}
      />
      {dated ? (
        <Segmented
          label={t("rep.title")}
          value={period}
          onChange={setPeriod}
          options={PERIODS.map((p) => ({ value: p, label: t(`rep.period.${p}` as MessageKey) }))}
        />
      ) : null}
      {groups && groupBy ? (
        <>
          <Text style={styles.label}>{t("rep.groupBy")}</Text>
          <Segmented
            label={t("rep.groupBy")}
            value={groupBy}
            onChange={(g) => setGroup((s) => ({ ...s, [kind]: g }))}
            options={groups.map((g) => ({ value: g, label: t(`rep.group.${g}` as MessageKey) }))}
          />
        </>
      ) : null}

      {report.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : report.isError ? (
        <ErrorState message={errorMessage(report.error, t)} retryLabel={t("common.retry")} onRetry={() => void report.refetch()} />
      ) : (
        <ReportTable report={report.data} />
      )}

      {report.data && report.data.rows.length > 0 ? (
        <>
          <Button
            title={exporting ? t("rep.exporting") : t("rep.export")}
            variant="outline"
            disabled={exporting}
            onPress={() => void exportCsv()}
          />
          {exportError ? <Text style={styles.error}>{exportError}</Text> : null}
        </>
      ) : null}
    </Screen>
  );
}

function ReportTable({ report }: { report: Report }) {
  const { t } = useAuth();
  const range =
    report.date_from && report.date_to
      ? t("rep.range", { from: formatBusinessDate(report.date_from), to: formatBusinessDate(report.date_to) })
      : t("rep.asOfToday");
  const cell = (row: Record<string, string | number | null> | null, key: string, type: Report["columns"][number]["type"]) =>
    formatCell(row?.[key] ?? null, type);
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.title}>
        {report.title}
      </Text>
      <Muted>{range}</Muted>
      {report.rows.length === 0 ? (
        <EmptyState message={t("rep.empty")} />
      ) : (
        <>
          {report.columns.length > 2 ? <Muted>{t("rep.scrollHint")}</Muted> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              <View style={[styles.row, styles.headerRow]}>
                {report.columns.map((c) => (
                  <Text key={c.key} style={[styles.cell, styles.headerCell, c.type !== "text" && styles.right]}>
                    {c.label}
                  </Text>
                ))}
              </View>
              {report.rows.map((row, i) => (
                <View
                  key={i}
                  style={styles.row}
                  accessible
                  accessibilityLabel={report.columns.map((c) => `${c.label}: ${cell(row, c.key, c.type)}`).join(", ")}
                >
                  {report.columns.map((c) => (
                    <Text key={c.key} style={[styles.cell, c.type !== "text" && styles.right]} numberOfLines={2}>
                      {cell(row, c.key, c.type)}
                    </Text>
                  ))}
                </View>
              ))}
              {report.totals ? (
                <View style={[styles.row, styles.totalRow]}>
                  {report.columns.map((c, i) => (
                    <Text key={c.key} style={[styles.cell, styles.totalCell, c.type !== "text" && styles.right]}>
                      {i === 0 && c.type === "text" ? t("rep.total") : cell(report.totals, c.key, c.type)}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          </ScrollView>
        </>
      )}
      {report.notes.map((note, i) => (
        <Muted key={i}>{note}</Muted>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
  title: { fontSize: font.md, fontWeight: "700", color: colors.navy },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.border },
  headerRow: { borderBottomColor: colors.navy },
  totalRow: { borderBottomWidth: 0 },
  cell: { width: 128, paddingVertical: space.sm, paddingHorizontal: space.xs, fontSize: font.sm, color: colors.text },
  headerCell: { fontWeight: "700", color: colors.navy },
  totalCell: { fontWeight: "700", color: colors.navy },
  right: { textAlign: "right", fontVariant: ["tabular-nums"] },
  error: { color: colors.danger, fontSize: font.sm },
});
