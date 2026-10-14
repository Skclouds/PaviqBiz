import { Stack } from "expo-router";

import { stackOptions } from "@/components/stack";
import { useAuth } from "@/lib/auth";

export default function CollectionsLayout() {
  const { t } = useAuth();
  return (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="index" options={{ title: t("coll.title") }} />
      <Stack.Screen name="[customerId]" options={{ title: t("coll.title") }} />
    </Stack>
  );
}
