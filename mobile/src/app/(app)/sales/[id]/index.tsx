import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { RefreshControl, StyleSheet, Text, View } from "react-native";

import { AmountRow, Badge, SectionTitle } from "@/components/kit";
import { PdfActions } from "@/components/pdf-actions";
import { Button, Card, ErrorState, Heading, LoadingState, Muted, Screen, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useCan, useOrgKey } from "@/lib/permissions";
import { saleState } from "@/lib/sale-status";
import type { ApiSuccess, Payment, Sale } from "@/lib/types";
import { colors, font, space } from "@/theme";

export default function SaleDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const query = useQuery({
    queryKey: orgKey("sale", id),
    queryFn: ({ signal }) => api.get<ApiSuccess<Sale>>(`/sales/${id}`, { signal }),
    select: (r) => r.data,
  });

  if (query.isPending) return <LoadingState label={t("common.loading")} />;
  if (query.isError) {
    // 404 for another business's sale or a deleted link: same friendly message, nothing revealed.
    return <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />;
  }
  const sale = query.data;
  const cancelled = sale.status === "CANCELLED";
  const canPay = can("payments:create") && !cancelled && sale.balance_due !== "0.00";

  return (
    <Screen onRefresh={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}>
      <View style={styles.head}>
        <Heading>{t("sale.title", { number: sale.display_number })}</Heading>
        <Badge
          text={saleState(sale, t)}
          tone={cancelled ? "neutral" : sale.payment_status === "PAID" ? "success" : sale.is_overdue ? "danger" : "warning"}
        />
        <Muted>
          {[sale.customer?.name ?? t("common.walkIn"), formatBusinessDate(sale.sale_date)].join(" · ")}
        </Muted>
        {cancelled && sale.cancel_reason ? <Muted>{t("sale.cancelledNote", { reason: sale.cancel_reason })}</Muted> : null}
      </View>

      <Card>
        {sale.items.map((item) => (
          <AmountRow key={item.id} label={`${item.description} × ${item.quantity}`} value={formatINR(item.total)} />
        ))}
        <View style={styles.divider} />
        <AmountRow label={t("sale.subtotal")} value={formatINR(sale.subtotal)} />
        {sale.discount_total !== "0.00" ? <AmountRow label={t("sale.discount")} value={formatINR(sale.discount_total)} /> : null}
        {sale.supply_type === "INTER" ? (
          <AmountRow label={t("sale.igst")} value={formatINR(sale.igst_total)} />
        ) : (
          <>
            <AmountRow label={t("sale.cgst")} value={formatINR(sale.cgst_total)} />
            <AmountRow label={sale.state_tax_name} value={formatINR(sale.sgst_total)} />
          </>
        )}
        <AmountRow label={t("sale.total")} value={formatINR(sale.total)} strong />
        <AmountRow label={t("sale.paid")} value={formatINR(sale.amount_paid)} />
        <AmountRow label={t("sale.balanceDue")} value={formatINR(sale.balance_due)} strong />
      </Card>

      {canPay ? <Button title={t("sale.recordPayment")} onPress={() => router.push(`/sales/${sale.id}/pay`)} /> : null}
      <PdfActions
        path={`/sales/${sale.id}/invoice.pdf`}
        filename={`Invoice-${sale.invoice_number}.pdf`}
        openLabel={t("sale.openInvoice")}
        shareLabel={t("sale.shareInvoice")}
      />

      <SectionTitle>{t("sale.payments")}</SectionTitle>
      {sale.payments.length === 0 ? <Muted>{t("sale.noPayments")}</Muted> : null}
      {sale.payments.map((payment) => (
        <PaymentCard key={payment.id} payment={payment} />
      ))}
    </Screen>
  );
}

function PaymentCard({ payment }: { payment: Payment }) {
  const { t } = useAuth();
  return (
    <Card>
      <View style={styles.paymentHead}>
        <Text style={[styles.paymentAmount, payment.is_voided && styles.voided]}>{formatINR(payment.amount)}</Text>
        {payment.is_voided ? <Badge text={t("sale.voided")} /> : null}
      </View>
      <Muted>
        {[formatBusinessDate(payment.payment_date), t(`method.${payment.method}` as MessageKey), payment.reference]
          .filter(Boolean)
          .join(" · ")}
      </Muted>
      {!payment.is_voided ? (
        <PdfActions
          path={`/payments/${payment.id}/receipt.pdf`}
          filename={`Receipt-${payment.id.slice(0, 8)}.pdf`}
          openLabel={t("sale.openReceipt")}
          shareLabel={t("sale.shareReceipt")}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.xs },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: space.xs },
  paymentHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  paymentAmount: { fontSize: font.lg, fontWeight: "700", color: colors.navy, fontVariant: ["tabular-nums"] },
  voided: { textDecorationLine: "line-through", color: colors.muted },
});
