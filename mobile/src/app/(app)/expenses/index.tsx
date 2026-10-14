import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ListItem } from "@/components/kit";
import { Button, EmptyState, ErrorState, Heading, LoadingState, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR, indiaToday, monthStart } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import type { ApiSuccess, Expense, ExpenseSummary, Paginated } from "@/lib/types";
import { colors, space } from "@/theme";

/** This month's expenses. Staff see only the ones they recorded (the server decides). */
export default function ExpensesList() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const today = indiaToday();
  const range = { date_from: monthStart(today), date_to: today };
  const summary = useQuery({
    queryKey: orgKey("expenses-summary", range),
    queryFn: ({ signal }) => api.get<ApiSuccess<ExpenseSummary>>("/expenses/summary", { query: range, signal }),
    select: (r) => r.data,
  });
  const query = useInfiniteQuery({
    queryKey: orgKey("expenses", range),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<Paginated<Expense>>("/expenses", { query: { ...range, page: pageParam, page_size: 30 }, signal }),
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.total_pages ? last.pagination.page + 1 : undefined,
  });
  const expenses = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <View style={styles.top}>
        {summary.data ? <Heading>{t("exp.month", { amount: formatINR(summary.data.total) })}</Heading> : null}
        <Button title={t("exp.add")} onPress={() => router.push("/expenses/new")} />
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={expenses}
          keyExtractor={(e) => e.id}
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
          ListEmptyComponent={<EmptyState message={t("exp.empty")} />}
          renderItem={({ item }) => (
            <ListItem
              title={item.payee ? `${item.category.name} · ${item.payee}` : item.category.name}
              subtitle={`${formatBusinessDate(item.expense_date)} · ${t(`method.${item.payment_method}` as MessageKey)}`}
              value={formatINR(item.amount)}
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
