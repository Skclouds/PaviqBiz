import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ListItem, SearchField, Segmented } from "@/components/kit";
import { EmptyState, ErrorState, LoadingState, Muted, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR } from "@/lib/format";
import type { MessageKey, TFunction } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import type { ApiSuccess, CollectionRow, CollectionView, CollectionsSummary, Paginated } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { colors, space } from "@/theme";

const VIEWS: CollectionView[] = ["all", "overdue", "due_today", "promised", "broken"];

/** Who owes money, most overdue first (GET /collections). */
export default function CollectionsList() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const [view, setView] = useState<CollectionView>("all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const summary = useQuery({
    queryKey: orgKey("collections-summary"),
    queryFn: ({ signal }) => api.get<ApiSuccess<CollectionsSummary>>("/collections/summary", { signal }),
    select: (r) => r.data,
  });
  const query = useInfiniteQuery({
    queryKey: orgKey("collections", { view, q }),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<Paginated<CollectionRow>>("/collections", { query: { view, q, page: pageParam, page_size: 30 }, signal }),
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.total_pages ? last.pagination.page + 1 : undefined,
  });
  const rows = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <View style={styles.top}>
        {summary.data ? (
          <Muted>
            {t("coll.summary", { count: summary.data.customers_owing, amount: formatINR(summary.data.outstanding) })}
            {summary.data.overdue !== "0.00" ? ` · ${t("coll.overdueAmount", { amount: formatINR(summary.data.overdue) })}` : ""}
          </Muted>
        ) : null}
        <SearchField value={search} onChangeText={setSearch} placeholder={t("sale.searchCustomers")} />
        <Segmented
          label={t("coll.title")}
          value={view}
          onChange={setView}
          options={VIEWS.map((v) => ({ value: v, label: t(`coll.view.${v}` as MessageKey) }))}
        />
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.customer_id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => {
                void query.refetch();
                void summary.refetch();
              }}
            />
          }
          onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
          ListEmptyComponent={<EmptyState message={view === "all" && !q ? t("coll.empty") : t("coll.noMatch")} />}
          renderItem={({ item }) => (
            <ListItem
              title={item.name}
              subtitle={rowDetail(item, t)}
              value={formatINR(item.outstanding)}
              valueTone={item.overdue !== "0.00" ? "danger" : undefined}
              onPress={() => router.push(`/collections/${item.customer_id}`)}
            />
          )}
        />
      )}
    </SafeAreaView>
  );
}

function rowDetail(row: CollectionRow, t: TFunction): string {
  if (row.promise && row.promise.outcome === "PENDING") {
    return t("coll.promiseOn", { amount: formatINR(row.promise.amount), date: formatBusinessDate(row.promise.promised_date) });
  }
  if (row.promise?.outcome === "BROKEN") return t("coll.outcome.BROKEN");
  if (row.days_late) return t("coll.daysLate", { days: row.days_late });
  return t("coll.open", { count: row.open_invoices });
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  top: { padding: space.lg, gap: space.md },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
});
