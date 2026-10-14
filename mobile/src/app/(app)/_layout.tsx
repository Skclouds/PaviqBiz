import { Redirect, usePathname } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect } from "react";

import { ErrorState, LoadingState } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { colors, font } from "@/theme";

/**
 * Everything behind sign-in. A deep link opened while signed out remembers its in-app path and
 * returns there after sign-in. Showing a screen is not the security boundary: the API checks the
 * session, business membership and permissions on every request.
 */
export default function SignedInLayout() {
  const { status, t, retry, setPendingPath } = useAuth();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "signedOut") setPendingPath(pathname);
  }, [status, pathname, setPendingPath]);

  if (status === "loading") return <LoadingState label={t("common.loading")} />;
  if (status === "unreachable") {
    return <ErrorState message={t("common.offline")} retryLabel={t("common.retry")} onRetry={retry} />;
  }
  if (status === "signedOut") return <Redirect href="/login" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.blue,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: font.sm, fontWeight: "600" },
        tabBarIconStyle: { display: "none" },
        tabBarStyle: { minHeight: 56 },
      }}
    >
      <Tabs.Screen name="dashboard" options={{ title: t("tabs.home") }} />
      <Tabs.Screen name="sales" options={{ title: t("tabs.sales") }} />
      <Tabs.Screen name="customers" options={{ title: t("tabs.customers") }} />
      <Tabs.Screen name="more" options={{ title: t("tabs.more") }} />
      {/* Opened from More (not tabs of their own), but real routes so links like /collections work. */}
      <Tabs.Screen name="account" options={{ title: t("tabs.account"), href: null }} />
      <Tabs.Screen name="business" options={{ title: t("tabs.business"), href: null }} />
      <Tabs.Screen name="collections" options={{ title: t("coll.title"), href: null }} />
      <Tabs.Screen name="inventory" options={{ title: t("stock.title"), href: null }} />
      <Tabs.Screen name="expenses" options={{ title: t("exp.title"), href: null }} />
      <Tabs.Screen name="tasks" options={{ title: t("tasks.title"), href: null }} />
      <Tabs.Screen name="purchases" options={{ title: t("pur.title"), href: null }} />
      <Tabs.Screen name="reports" options={{ title: t("rep.title"), href: null }} />
      <Tabs.Screen name="notifications" options={{ title: t("notif.title"), href: null }} />
      <Tabs.Screen name="assistant" options={{ title: t("ai.title"), href: null }} />
    </Tabs>
  );
}
