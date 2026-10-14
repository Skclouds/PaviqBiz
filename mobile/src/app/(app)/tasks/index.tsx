import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Badge, Segmented } from "@/components/kit";
import { Button, EmptyState, ErrorState, LoadingState, Muted, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import type { Paginated, Task } from "@/lib/types";
import { colors, font, radius, space } from "@/theme";

export default function TasksList() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"open" | "done">("open");
  const [who, setWho] = useState<"me" | "all">("me");
  const [error, setError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: orgKey("tasks", { status, who }),
    queryFn: ({ signal }) =>
      api.get<Paginated<Task>>("/tasks", {
        query: { status, assignee: who === "me" ? "me" : undefined, page_size: 100 },
        signal,
      }),
  });
  const toggle = useMutation({
    mutationFn: (task: Task) => api.patch(`/tasks/${task.id}`, { status: task.status === "DONE" ? "TODO" : "DONE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orgKey("tasks") }),
    onError: (e) => setError(errorMessage(e, t)),
  });

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <View style={styles.top}>
        <Button title={t("tasks.add")} onPress={() => router.push("/tasks/new")} />
        <Segmented
          label={t("tasks.title")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "open", label: t("tasks.open") },
            { value: "done", label: t("tasks.done") },
          ]}
        />
        <Segmented
          label={t("tasks.mine")}
          value={who}
          onChange={setWho}
          options={[
            { value: "me", label: t("tasks.mine") },
            { value: "all", label: t("tasks.everyone") },
          ]}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
      {query.isPending ? (
        <LoadingState label={t("common.loading")} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, t)} retryLabel={t("common.retry")} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          data={query.data.data}
          keyExtractor={(task) => task.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />}
          ListEmptyComponent={<EmptyState message={status === "open" ? t("tasks.empty") : t("tasks.emptyDone")} />}
          renderItem={({ item }) => (
            <View style={styles.task}>
              <View style={styles.taskText}>
                <Text style={[styles.title, item.status === "DONE" && styles.done]}>{item.title}</Text>
                <Muted>
                  {[
                    item.due_date ? t("tasks.due", { date: formatBusinessDate(item.due_date) }) : null,
                    item.assignee ? t("tasks.for", { name: item.assignee.full_name }) : null,
                    item.customer?.name,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Muted>
                <View style={styles.badges}>
                  {item.is_overdue ? <Badge text={t("tasks.overdue")} tone="danger" /> : null}
                  {item.priority === "HIGH" ? <Badge text={t(`prio.${item.priority}` as MessageKey)} tone="warning" /> : null}
                </View>
              </View>
              {item.can_edit ? (
                <Button
                  title={item.status === "DONE" ? t("tasks.reopen") : t("tasks.markDone")}
                  variant="outline"
                  disabled={toggle.isPending}
                  onPress={() => toggle.mutate(item)}
                />
              ) : null}
            </View>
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
  task: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  taskText: { flex: 1, gap: 2 },
  title: { fontSize: font.md, fontWeight: "600", color: colors.navy },
  done: { textDecorationLine: "line-through", color: colors.muted },
  badges: { flexDirection: "row", gap: space.xs },
  error: { color: colors.danger, fontSize: font.sm },
});
