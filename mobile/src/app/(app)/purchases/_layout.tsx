import { Stack } from "expo-router";

import { stackOptions } from "@/components/stack";
import { useAuth } from "@/lib/auth";

export default function PurchasesLayout() {
  const { t } = useAuth();
  return (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="index" options={{ title: t("pur.title") }} />
      <Stack.Screen name="new" options={{ title: t("pur.new") }} />
      <Stack.Screen name="[id]/index" options={{ title: t("pur.title") }} />
      <Stack.Screen name="[id]/pay" options={{ title: t("purchase.pay"), presentation: "modal" }} />
    </Stack>
  );
}
