import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ListItem, SearchField, Segmented } from "@/components/kit";
import { Button, EmptyState, ErrorState, LoadingState, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR } from "@/lib/format";
import { useCan, useOrgKey } from "@/lib/permissions";
import type { Paginated, PurchaseSummary } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { colors, space } from "@/theme";

export default function PurchasesList() {
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const [filter, setFilter] = useState<"all" | "due">("all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const query = useInfiniteQuery({
    queryKey: orgKey("purchases", { filter, q }),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<Paginated<PurchaseSummary>>("/purchases", {
        query: { q, payment: filter === "due" ? "due" : undefined, page: pageParam, page_size: 20 },
        signal,
      }),
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.total_pages ? last.pagination.page + 1 : undefined,
  });
  const bills = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <View style={styles.top}>
        {can("purchases:manage") ? <Button title={t("pur.new")} onPress={() => router.push("/purchases/new")} /> : null}
        <SearchField value={search} onChangeText={setSearch} placeholder={t("purchase.searchSuppliers")} />
        <Segmented
          label={t("pur.title")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("pur.filterAll") },
            { value: "due", label: t("pur.filterDue") },
          ]}
        />
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={bills}
          keyExtractor={(b) => b.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
          onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
          ListEmptyComponent={<EmptyState message={q || filter === "due" ? t("pur.noMatch") : t("pur.empty")} />}
          renderItem={({ item }) => (
            <ListItem
              title={`${item.display_number} · ${item.supplier.name}`}
              subtitle={[
                formatBusinessDate(item.bill_date),
                item.status === "CANCELLED"
                  ? t("sales.cancelled")
                  : item.payment_status === "PAID"
                    ? t("payStatus.PAID")
                    : t("pur.due", { amount: formatINR(item.balance_due) }),
              ].join(" · ")}
              value={formatINR(item.total)}
              valueTone={item.status === "CANCELLED" ? "muted" : undefined}
              onPress={() => router.push(`/purchases/${item.id}`)}
            />
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  top: { padding: space.lg, gap: space.md },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
});
