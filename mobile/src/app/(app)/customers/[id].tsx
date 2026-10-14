import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { RefreshControl, StyleSheet, View } from "react-native";

import { AmountRow, ListItem, SectionTitle } from "@/components/kit";
import { Button, Card, ErrorState, Heading, LoadingState, Muted, Screen, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR } from "@/lib/format";
import { useCan, useOrgKey } from "@/lib/permissions";
import { saleState } from "@/lib/sale-status";
import type { ApiSuccess, Customer, Paginated, SaleSummary, SalesTotals } from "@/lib/types";
import { space } from "@/theme";

export default function CustomerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const customer = useQuery({
    queryKey: orgKey("customer", id),
    queryFn: ({ signal }) => api.get<ApiSuccess<Customer>>(`/customers/${id}`, { signal }),
    select: (r) => r.data,
  });
  const canSeeSales = can("sales:view");
  const totals = useQuery({
    queryKey: orgKey("customer-totals", id),
    queryFn: ({ signal }) => api.get<ApiSuccess<SalesTotals>>("/sales/summary", { query: { customer_id: id }, signal }),
    select: (r) => r.data,
    enabled: canSeeSales,
  });
  const sales = useQuery({
    queryKey: orgKey("customer-sales", id),
    queryFn: ({ signal }) =>
      api.get<Paginated<SaleSummary>>("/sales", { query: { customer_id: id, page_size: 20 }, signal }),
    enabled: canSeeSales,
  });

  if (customer.isPending) return <LoadingState label={t("common.loading")} />;
  if (customer.isError) {
    return <ErrorState message={errorMessage(customer.error, t)} retryLabel={t("common.retry")} onRetry={() => void customer.refetch()} />;
  }
  const c = customer.data;
  const refresh = () => {
    void customer.refetch();
    void totals.refetch();
    void sales.refetch();
  };

  return (
    <Screen onRefresh={<RefreshControl refreshing={customer.isRefetching} onRefresh={refresh} />}>
      <View style={styles.head}>
        <Heading>{c.name}</Heading>
        {[c.phone, c.email, c.city, c.gstin].filter(Boolean).length ? (
          <Muted>{[c.phone, c.email, c.city, c.gstin].filter(Boolean).join(" · ")}</Muted>
        ) : null}
      </View>
      {c.phone ? (
        <Button title={t("customer.call", { phone: c.phone })} variant="outline" onPress={() => void Linking.openURL(`tel:${c.phone}`)} />
      ) : null}
      {can("sales:create") && !c.is_archived ? (
        <Button
          title={t("customer.newSale", { name: c.name })}
          onPress={() => router.push({ pathname: "/sales/new", params: { customerId: c.id, customerName: c.name } })}
        />
      ) : null}

      {can("collections:view") ? (
        <ListItem
          title={t("coll.title")}
          subtitle={t("customer.collections")}
          onPress={() => router.push(`/collections/${c.id}`)}
        />
      ) : null}
      {totals.data ? (
        <Card>
          <AmountRow label={t("customer.totalSales")} value={formatINR(totals.data.total_sales)} />
          <AmountRow label={t("customer.owes")} value={formatINR(totals.data.outstanding)} strong />
        </Card>
      ) : null}

      {canSeeSales ? (
        <>
          <SectionTitle>{t("customer.sales")}</SectionTitle>
          {sales.data && sales.data.data.length === 0 ? <Muted>{t("customer.noSales")}</Muted> : null}
          {sales.data?.data.map((sale) => (
            <ListItem
              key={sale.id}
              title={sale.display_number}
              subtitle={`${formatBusinessDate(sale.sale_date)} · ${saleState(sale, t)}`}
              value={formatINR(sale.total)}
              onPress={() => router.push(`/sales/${sale.id}`)}
            />
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.xs },
});
