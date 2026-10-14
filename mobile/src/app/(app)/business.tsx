import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { EmptyState, Heading, Screen, errorMessage } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { colors, font, radius, space, touchTarget } from "@/theme";

/** The businesses this person belongs to (from their session). Switching is done by the server,
 * which checks membership; the app never decides which business's data it may read. */
export default function BusinessScreen() {
  const { session, switchBusiness, t } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const memberships = session?.memberships ?? [];
  const currentId = session?.organization?.id;

  const choose = async (id: string, name: string) => {
    setBusyId(id);
    setMessage(null);
    try {
      await switchBusiness(id);
      setMessage({ text: t("business.switched", { name }), error: false });
    } catch (e) {
      setMessage({ text: errorMessage(e, t), error: true });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Screen>
      <Heading>{t("business.title")}</Heading>
      {memberships.length === 0 ? <EmptyState message={t("business.none")} /> : null}
      {memberships.map((m) => {
        const current = m.organization_id === currentId;
        return (
          <Pressable
            key={m.organization_id}
            accessibilityRole="button"
            accessibilityState={{ selected: current, busy: busyId === m.organization_id }}
            accessibilityLabel={
              current ? `${m.organization_name}, ${t("business.current")}` : t("business.switch", { name: m.organization_name })
            }
            disabled={current || busyId !== null}
            onPress={() => void choose(m.organization_id, m.organization_name)}
            style={({ pressed }) => [styles.item, current && styles.current, pressed && styles.pressed]}
          >
            <View style={styles.itemText}>
              <Text style={styles.name} numberOfLines={2}>
                {m.organization_name}
              </Text>
              <Text style={styles.role}>{t(m.role === "OWNER" ? "business.role.OWNER" : "business.role.STAFF")}</Text>
            </View>
            {current ? <Text style={styles.badge}>{t("business.current")}</Text> : null}
          </Pressable>
        );
      })}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={message.error ? styles.error : styles.ok}>
          {message.text}
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  item: {
    minHeight: touchTarget + 16,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  current: { borderColor: colors.blue, backgroundColor: colors.tint },
  pressed: { opacity: 0.7 },
  itemText: { flex: 1, gap: 2 },
  name: { fontSize: font.md, fontWeight: "600", color: colors.navy },
  role: { fontSize: font.sm, color: colors.muted },
  badge: { fontSize: font.sm, fontWeight: "700", color: colors.blue },
  error: { color: colors.danger, fontSize: font.sm },
  ok: { color: colors.success, fontSize: font.sm },
});
