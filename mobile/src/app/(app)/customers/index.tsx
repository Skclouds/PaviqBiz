import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ListItem, SearchField } from "@/components/kit";
import { Button, EmptyState, ErrorState, LoadingState, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCan, useOrgKey } from "@/lib/permissions";
import type { Customer, Paginated } from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { colors, space } from "@/theme";

export default function CustomersList() {
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const query = useInfiniteQuery({
    queryKey: orgKey("customers", { q }),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.get<Paginated<Customer>>("/customers", { query: { q, sort: "name", page: pageParam, page_size: 30 }, signal }),
    getNextPageParam: (last) =>
      last.pagination.page < last.pagination.total_pages ? last.pagination.page + 1 : undefined,
  });
  const customers = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <View style={styles.top}>
        {can("customers:create") ? (
          <Button title={t("customers.add")} onPress={() => router.push("/customers/new")} />
        ) : null}
        <SearchField value={search} onChangeText={setSearch} placeholder={t("customers.search")} />
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={customers}
          keyExtractor={(c) => c.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
          onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
          ListEmptyComponent={<EmptyState message={q ? t("customers.noMatch") : t("customers.empty")} />}
          renderItem={({ item }) => (
            <ListItem
              title={item.name}
              subtitle={[item.phone, item.city].filter(Boolean).join(" · ")}
              onPress={() => router.push(`/customers/${item.id}`)}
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
