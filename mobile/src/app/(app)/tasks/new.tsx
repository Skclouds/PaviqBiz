import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { DateChoice, FieldError, Segmented } from "@/components/kit";
import { Button, Screen, TextField, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useOrgKey } from "@/lib/permissions";
import type { TaskPriority } from "@/lib/types";
import { colors, font } from "@/theme";

/** A quick task, assigned to the person creating it (assigning others stays on the website). */
export default function NewTask() {
  const { t, session } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM");
  const [due, setDue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      api.post("/tasks", {
        title: title.trim(),
        priority,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(due ? { due_date: due } : {}),
        ...(session?.user.id ? { assignee_id: session.user.id } : {}),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orgKey("tasks") });
      router.back();
    },
    onError: (e) => setError(errorMessage(e, t)),
  });
  const submit = () => {
    if (!title.trim()) return setError(t("task.errTitle"));
    setError(null);
    save.mutate();
  };
  return (
    <Screen>
      <TextField label={t("task.title")} value={title} onChangeText={setTitle} />
      <TextField label={t("task.description")} value={description} onChangeText={setDescription} multiline />
      <Text style={styles.label}>{t("task.priority")}</Text>
      <Segmented
        label={t("task.priority")}
        value={priority}
        onChange={setPriority}
        options={[
          { value: "LOW", label: t("prio.LOW") },
          { value: "MEDIUM", label: t("prio.MEDIUM") },
          { value: "HIGH", label: t("prio.HIGH") },
        ]}
      />
      <DateChoice
        label={t("task.due")}
        value={due}
        onChange={setDue}
        allowNone
        labels={{ today: t("when.today"), tomorrow: t("when.tomorrow"), week: t("when.week"), none: t("when.none"), pick: t("when.pick") }}
      />
      <FieldError message={error} />
      <Button title={save.isPending ? t("task.saving") : t("task.save")} disabled={save.isPending} onPress={submit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
});
