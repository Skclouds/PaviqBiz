import { Stack } from "expo-router";

import { stackOptions } from "@/components/stack";
import { useAuth } from "@/lib/auth";

export default function CustomersLayout() {
  const { t } = useAuth();
  return (
    <Stack
      screenOptions={stackOptions}
    >
      <Stack.Screen name="index" options={{ title: t("customers.title") }} />
      <Stack.Screen name="new" options={{ title: t("customers.add") }} />
      <Stack.Screen name="[id]" options={{ title: t("customers.title") }} />
    </Stack>
  );
}
