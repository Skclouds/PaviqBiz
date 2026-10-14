import { Stack } from "expo-router";

import { stackOptions } from "@/components/stack";
import { useAuth } from "@/lib/auth";

export default function SalesLayout() {
  const { t } = useAuth();
  return (
    <Stack
      screenOptions={stackOptions}
    >
      <Stack.Screen name="index" options={{ title: t("sales.title") }} />
      <Stack.Screen name="new" options={{ title: t("sale.newTitle") }} />
      <Stack.Screen name="[id]/index" options={{ title: t("sales.title") }} />
      <Stack.Screen name="[id]/pay" options={{ title: t("pay.title"), presentation: "modal" }} />
    </Stack>
  );
}
