import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ListItem } from "@/components/kit";
import { Button, EmptyState, ErrorState, Heading, LoadingState, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate } from "@/lib/format";
import { inAppLink } from "@/lib/links";
import { useOrgKey } from "@/lib/permissions";
import type { AppNotification, Paginated } from "@/lib/types";
import { colors, space } from "@/theme";

/** Task reminders, low stock and promise alerts for this person in this business. */
export default function Notifications() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: orgKey("notifications"),
    queryFn: ({ signal }) => api.get<Paginated<AppNotification>>("/notifications", { query: { page_size: 50 }, signal }),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: orgKey("notifications") });
  const read = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSettled: refresh,
  });
  const readAll = useMutation({ mutationFn: () => api.post("/notifications/read-all"), onSettled: refresh });

  const open = (n: AppNotification) => {
    if (!n.is_read) read.mutate(n.id);
    const link = inAppLink(n.link);
    if (link) router.push(link as Href);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <View style={styles.top}>
        <Heading>{t("notif.title")}</Heading>
        {query.data?.data.some((n) => !n.is_read) ? (
          <Button title={t("notif.markAll")} variant="outline" disabled={readAll.isPending} onPress={() => readAll.mutate()} />
        ) : null}
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={query.data.data}
          keyExtractor={(n) => n.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
          ListEmptyComponent={<EmptyState message={t("notif.empty")} />}
          renderItem={({ item }) => (
            <ListItem
              title={item.is_read ? item.title : `● ${item.title}`}
              subtitle={[item.body, formatBusinessDate(item.created_at.slice(0, 10))].filter(Boolean).join(" · ")}
              value={item.is_read ? undefined : t("notif.new")}
              label={`${item.is_read ? "" : `${t("notif.new")}: `}${item.title}. ${item.body ?? ""}`}
              onPress={() => open(item)}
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
