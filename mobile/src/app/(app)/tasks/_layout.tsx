import { Stack } from "expo-router";

import { stackOptions } from "@/components/stack";
import { useAuth } from "@/lib/auth";

export default function TasksLayout() {
  const { t } = useAuth();
  return (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="index" options={{ title: t("tasks.title") }} />
      <Stack.Screen name="new" options={{ title: t("tasks.add") }} />
    </Stack>
  );
}
