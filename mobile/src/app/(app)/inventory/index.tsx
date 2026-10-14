import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ListItem, SearchField, Segmented } from "@/components/kit";
import { EmptyState, ErrorState, LoadingState, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useOrgKey } from "@/lib/permissions";
import type { Paginated, StockItem } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { colors, space } from "@/theme";

type Filter = "all" | "low" | "out";

/** Products that track stock (GET /inventory). The low/out filters are the server's alerts. */
export default function StockList() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const params = useLocalSearchParams<{ status?: string }>();
  const [filter, setFilter] = useState<Filter>(params.status === "low" || params.status === "out" ? params.status : "all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const query = useInfiniteQuery({
    queryKey: orgKey("inventory", { filter, q }),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<Paginated<StockItem>>("/inventory", { query: { status: filter, q, page: pageParam, page_size: 50 }, signal }),
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.total_pages ? last.pagination.page + 1 : undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <View style={styles.top}>
        <SearchField value={search} onChangeText={setSearch} placeholder={t("stock.search")} />
        <Segmented
          label={t("stock.title")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("stock.filter.all") },
            { value: "low", label: t("stock.filter.low") },
            { value: "out", label: t("stock.filter.out") },
          ]}
        />
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
          onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
          ListEmptyComponent={<EmptyState message={filter === "all" && !q ? t("stock.empty") : t("stock.noMatch")} />}
          renderItem={({ item }) => (
            <ListItem
              title={item.name}
              subtitle={[
                item.is_out_of_stock ? t("stock.out") : item.is_low_stock ? t("stock.low") : null,
                item.reorder_level ? t("stock.reorder", { qty: item.reorder_level }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              value={`${item.stock_quantity} ${item.unit}`}
              valueTone={item.is_out_of_stock || item.is_low_stock ? "danger" : undefined}
              onPress={() => router.push(`/inventory/${item.id}`)}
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
