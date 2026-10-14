import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { RefreshControl, StyleSheet, View } from "react-native";

import { AmountRow, Badge, ListItem, SectionTitle } from "@/components/kit";
import { Button, Card, ErrorState, Heading, LoadingState, Muted, Screen, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useCan, useOrgKey } from "@/lib/permissions";
import type { ApiSuccess, Purchase } from "@/lib/types";
import { colors, space } from "@/theme";

export default function PurchaseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const query = useQuery({
    queryKey: orgKey("purchase", id),
    queryFn: ({ signal }) => api.get<ApiSuccess<Purchase>>(`/purchases/${id}`, { signal }),
    select: (r) => r.data,
  });
  if (query.isPending) return <LoadingState label={t("common.loading")} />;
  if (query.isError) {
    return <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />;
  }
  const p = query.data;
  const cancelled = p.status === "CANCELLED";
  return (
    <Screen onRefresh={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}>
      <View style={styles.head}>
        <Heading>{t("purchase.title", { number: p.display_number })}</Heading>
        <Badge
          text={cancelled ? t("sales.cancelled") : p.payment_status === "PAID" ? t("payStatus.PAID") : t("pur.due", { amount: formatINR(p.balance_due) })}
          tone={cancelled ? "neutral" : p.payment_status === "PAID" ? "success" : p.is_overdue ? "danger" : "warning"}
        />
        <Muted>
          {[p.supplier.name, formatBusinessDate(p.bill_date), p.bill_number ? t("purchase.billNo", { number: p.bill_number }) : null]
            .filter(Boolean)
            .join(" · ")}
        </Muted>
      </View>
      <Card>
        {p.items.map((item) => (
          <AmountRow key={item.id} label={`${item.description} × ${item.quantity}`} value={formatINR(item.total)} />
        ))}
        <View style={styles.divider} />
        <AmountRow label={t("sale.subtotal")} value={formatINR(p.subtotal)} />
        {p.supply_type === "INTER" ? (
          <AmountRow label={t("sale.igst")} value={formatINR(p.igst_total)} />
        ) : (
          <>
            <AmountRow label={t("sale.cgst")} value={formatINR(p.cgst_total)} />
            <AmountRow label="SGST" value={formatINR(p.sgst_total)} />
          </>
        )}
        <AmountRow label={t("sale.total")} value={formatINR(p.total)} strong />
        <AmountRow label={t("sale.paid")} value={formatINR(p.amount_paid)} />
        <AmountRow label={t("purchase.toPay")} value={formatINR(p.balance_due)} strong />
      </Card>
      {can("purchases:manage") && !cancelled && p.balance_due !== "0.00" ? (
        <Button title={t("purchase.pay")} onPress={() => router.push(`/purchases/${p.id}/pay`)} />
      ) : null}
      <SectionTitle>{t("sale.payments")}</SectionTitle>
      {p.payments.length === 0 ? <Muted>{t("purchase.noPayments")}</Muted> : null}
      {p.payments.map((pay) => (
        <ListItem
          key={pay.id}
          title={formatINR(pay.amount)}
          subtitle={[formatBusinessDate(pay.payment_date), t(`method.${pay.method}` as MessageKey), pay.reference, pay.voided_at ? t("sale.voided") : null]
            .filter(Boolean)
            .join(" · ")}
        />
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.xs },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: space.xs },
});
