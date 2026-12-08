import { StyleSheet, Text, View } from "react-native";

import type { TFunction } from "@/lib/i18n";
import type { SessionSubscription } from "@/lib/types";
import { colors, font, radius, space } from "@/theme";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days left until `iso`, rounded up (14 right after a 14-day trial starts; 1 in the last
 * 24 hours; 0 once it has passed). */
export function daysLeft(iso: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / DAY_MS));
}

/** Shows the business's plan: trial days left, the free Starter plan, or a payment due. */
export function PlanBanner({
  subscription,
  t,
  now,
}: {
  subscription: SessionSubscription | undefined;
  t: TFunction;
  now?: Date;
}) {
  if (!subscription) return null;
  let title: string;
  let detail: string;
  let tone: "info" | "warning" = "info";
  if (subscription.status === "TRIALING" && subscription.trial_ends_at) {
    const days = daysLeft(subscription.trial_ends_at, now);
    title = days <= 1 ? t("plan.trialToday") : t("plan.trial", { days });
    detail = t("plan.trialDetail", { plan: subscription.plan_name });
    if (days <= 3) tone = "warning";
  } else if (subscription.status === "PAST_DUE") {
    title = t("plan.pastDue", { plan: subscription.plan_name });
    detail = t("plan.pastDueDetail");
    tone = "warning";
  } else if (subscription.plan_code === "STARTER") {
    title = t("plan.starter");
    detail = t("plan.starterDetail");
  } else {
    return null; // a paid plan: nothing to say
  }
  return (
    <View accessibilityRole="summary" style={[styles.box, tone === "warning" && styles.warning]}>
      <Text style={[styles.title, tone === "warning" && styles.warningText]}>{title}</Text>
      <Text style={styles.detail}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.tint,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  warning: { backgroundColor: "#fffbeb", borderColor: "#fcd34d" },
  title: { color: colors.navy, fontSize: font.md, fontWeight: "700" },
  warningText: { color: colors.warning },
  detail: { color: colors.muted, fontSize: font.sm },
});
