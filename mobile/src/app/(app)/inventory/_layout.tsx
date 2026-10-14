import { Stack } from "expo-router";

import { stackOptions } from "@/components/stack";
import { useAuth } from "@/lib/auth";

export default function InventoryLayout() {
  const { t } = useAuth();
  return (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="index" options={{ title: t("stock.title") }} />
      <Stack.Screen name="[productId]" options={{ title: t("stock.title") }} />
    </Stack>
  );
}
