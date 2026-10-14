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
import { saleState } from "@/lib/sale-status";
import type { Paginated, SaleSummary } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { colors, space } from "@/theme";

type Filter = "all" | "due";

export default function SalesList() {
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const q = useDebounced(search.trim());

  const query = useInfiniteQuery({
    queryKey: orgKey("sales", { q, filter }),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<Paginated<SaleSummary>>("/sales", {
        query: { q, payment: filter === "due" ? "due" : undefined, page: pageParam, page_size: 20 },
        signal,
      }),
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.total_pages ? last.pagination.page + 1 : undefined,
  });
  const sales = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <View style={styles.top}>
        {can("sales:create") ? <Button title={t("sales.new")} onPress={() => router.push("/sales/new")} /> : null}
        <SearchField value={search} onChangeText={setSearch} placeholder={t("sales.search")} />
        <Segmented
          label={t("sales.title")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("sales.filterAll") },
            { value: "due", label: t("sales.filterDue") },
          ]}
        />
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={sales}
          keyExtractor={(s) => s.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
          onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
          ListEmptyComponent={<EmptyState message={q || filter === "due" ? t("sales.noMatch") : t("sales.empty")} />}
          renderItem={({ item }) => (
            <ListItem
              title={`${item.display_number} · ${item.customer?.name ?? t("common.walkIn")}`}
              subtitle={`${formatBusinessDate(item.sale_date)} · ${saleState(item, t)}`}
              value={formatINR(item.total)}
              valueTone={item.status === "CANCELLED" ? "muted" : undefined}
              onPress={() => router.push(`/sales/${item.id}`)}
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
