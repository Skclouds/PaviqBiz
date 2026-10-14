import type { ErrorBoundaryProps } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/ui";
import { getCurrentLocale, makeT } from "@/lib/i18n";
import { colors, font, space } from "@/theme";

/** Shown if a screen crashes. No error details on screen (they may contain business data). */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const t = makeT(getCurrentLocale());
  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={styles.title}>
        {t("error.title")}
      </Text>
      <Text style={styles.text}>{t("common.error")}</Text>
      <Button title={t("common.retry")} onPress={() => void retry()} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.lg, padding: space.xl },
  title: { fontSize: font.xl, fontWeight: "700", color: colors.navy },
  text: { fontSize: font.md, color: colors.muted, textAlign: "center" },
});
