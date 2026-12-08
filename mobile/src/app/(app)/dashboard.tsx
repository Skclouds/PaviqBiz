import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { RefreshControl, StyleSheet, Text, View } from "react-native";

import {
  Button,
  Card,
  ErrorState,
  Heading,
  LoadingState,
  Muted,
  Screen,
  errorMessage,
} from "@/components/ui";
import { CreateBusiness } from "@/components/create-business";
import { PlanBanner } from "@/components/plan-banner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR } from "@/lib/format";
import { useCan, useOrgKey } from "@/lib/permissions";
import type { ApiSuccess, Dashboard } from "@/lib/types";
import { colors, font, space } from "@/theme";

/** Home: this month's real numbers from GET /dashboard. Blocks the person may not see are null
 * (e.g. staff and business-wide expenses) and are simply not shown. */
export default function DashboardScreen() {
  const { session, t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const organization = session?.organization;
  const unread = useQuery({
    queryKey: orgKey("notifications", "unread"),
    queryFn: ({ signal }) => api.get<ApiSuccess<{ count: number }>>("/notifications/unread-count", { signal }),
    select: (r) => r.data.count,
    enabled: Boolean(organization && !organization.suspended),
    refetchInterval: 60_000,
  });
  const query = useQuery({
    // Keyed by business: switching never shows the previous business's numbers.
    queryKey: orgKey("dashboard"),
    queryFn: ({ signal }) => api.get<ApiSuccess<Dashboard>>("/dashboard", { signal }),
    enabled: Boolean(organization && !organization.suspended),
    select: (result) => result.data,
  });

  if (!organization) return <CreateBusiness />;
  if (organization.suspended) {
    return (
      <Screen scroll={false}>
        <ErrorState message={t("business.suspended", { name: organization.name })} retryLabel="" />
      </Screen>
    );
  }
  if (query.isPending) return <LoadingState label={t("common.loading")} />;
  if (query.isError) {
    return (
      <ErrorState
        message={errorMessage(query.error, t)}
        retryLabel={t("common.retry")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const d = query.data;
  const nothingYet =
    (d.sales?.count ?? 0) === 0 && (d.payments?.count ?? 0) === 0 && (d.expenses?.count ?? 0) === 0;
  const restricted = !d.expenses || !d.payments;

  return (
    <Screen
      onRefresh={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
    >
      <Button
        title={unread.data ? `${t("home.notifications")} · ${t("home.unread", { count: unread.data })}` : t("home.notifications")}
        variant="outline"
        onPress={() => router.push("/notifications")}
      />
      <PlanBanner subscription={organization.subscription} t={t} />
      <View>
        <Heading>{t("home.title", { business: organization.name })}</Heading>
        <Muted>
          {t("home.period", {
            from: formatBusinessDate(d.period.date_from),
            to: formatBusinessDate(d.period.date_to),
          })}
        </Muted>
      </View>

      {d.sales ? (
        <Metric label={t("home.sales")} value={formatINR(d.sales.total)} hint={t("home.count", { count: d.sales.count })} />
      ) : null}
      {d.payments ? (
        <Metric
          label={t("home.received")}
          value={formatINR(d.payments.received)}
          hint={t("home.count", { count: d.payments.count })}
        />
      ) : null}
      {d.expenses ? (
        <Metric
          label={t("home.expenses")}
          value={formatINR(d.expenses.total)}
          hint={t("home.count", { count: d.expenses.count })}
        />
      ) : null}
      {d.dues ? (
        <Metric
          label={t("home.dues")}
          value={formatINR(d.dues.outstanding)}
          hint={t("home.overdue", { amount: formatINR(d.dues.overdue) })}
          tone={d.dues.overdue_count > 0 ? "warning" : undefined}
        />
      ) : null}
      {d.dues && can("collections:view") ? (
        <Button title={t("home.seeCollections")} variant="outline" onPress={() => router.push("/collections")} />
      ) : null}
      {d.inventory && d.inventory.tracked > 0 ? (
        <Metric
          label={t("home.lowStock")}
          value={String(d.inventory.low_stock + d.inventory.out_of_stock)}
          hint={t("home.lowStockValue", { low: d.inventory.low_stock, out: d.inventory.out_of_stock })}
          tone={d.inventory.out_of_stock > 0 ? "warning" : undefined}
        />
      ) : null}
      {d.inventory && d.inventory.low_stock + d.inventory.out_of_stock > 0 && can("inventory:view") ? (
        <Button
          title={t("home.seeStock")}
          variant="outline"
          onPress={() => router.push({ pathname: "/inventory", params: { status: "low" } })}
        />
      ) : null}

      {d.dues && d.dues.top_customers.length > 0 ? (
        <Card>
          <Text accessibilityRole="header" style={styles.cardTitle}>
            {t("home.topDues")}
          </Text>
          {d.dues.top_customers.slice(0, 5).map((c, i) => (
            <View key={c.customer_id ?? `walk-in-${i}`} style={styles.row}>
              <Text style={styles.rowName} numberOfLines={1}>
                {c.name}
              </Text>
              <Text style={styles.rowValue}>{formatINR(c.outstanding)}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {nothingYet ? <Muted>{t("home.empty")}</Muted> : null}
      {restricted ? <Muted>{t("home.restricted")}</Muted> : null}
    </Screen>
  );
}

function Metric({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warning";
}) {
  return (
    <Card label={`${label}: ${value}${hint ? `. ${hint}` : ""}`}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      {hint ? <Text style={[styles.metricHint, tone === "warning" && styles.warning]}>{hint}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  metricLabel: { fontSize: font.sm, color: colors.muted, fontWeight: "600" },
  metricValue: { fontSize: font.xxl, color: colors.navy, fontWeight: "700", fontVariant: ["tabular-nums"] },
  metricHint: { fontSize: font.sm, color: colors.muted },
  warning: { color: colors.warning, fontWeight: "600" },
  cardTitle: { fontSize: font.md, fontWeight: "700", color: colors.navy, marginBottom: space.sm },
  row: { flexDirection: "row", justifyContent: "space-between", gap: space.md, paddingVertical: space.xs },
  rowName: { flex: 1, fontSize: font.md, color: colors.text },
  rowValue: { fontSize: font.md, color: colors.text, fontVariant: ["tabular-nums"] },
});
