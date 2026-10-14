import { Stack } from "expo-router";

import { stackOptions } from "@/components/stack";
import { useAuth } from "@/lib/auth";

export default function ExpensesLayout() {
  const { t } = useAuth();
  return (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="index" options={{ title: t("exp.title") }} />
      <Stack.Screen name="new" options={{ title: t("exp.add") }} />
    </Stack>
  );
}
