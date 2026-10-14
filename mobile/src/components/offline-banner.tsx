import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/lib/auth";
import { useIsOnline } from "@/lib/network";
import { colors, font, space } from "@/theme";

/** A plain strip at the top while the phone has no connection. */
export function OfflineBanner() {
  const online = useIsOnline();
  const { t } = useAuth();
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View style={[styles.banner, { paddingTop: insets.top + space.xs }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={styles.text}>{t("net.offline")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: colors.navy, paddingHorizontal: space.lg, paddingBottom: space.sm },
  text: { color: colors.onBrand, fontSize: font.sm, textAlign: "center" },
});
