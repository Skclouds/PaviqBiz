import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, NetworkError } from "@/lib/api";
import type { TFunction } from "@/lib/i18n";
import { colors, font, radius, space, touchTarget } from "@/theme";

/** A person-friendly message for any error (never a stack trace or raw response). */
export function errorMessage(error: unknown, t: TFunction): string {
  if (error instanceof NetworkError) {
    return error.reason === "timeout" ? t("common.timeout") : t("common.offline");
  }
  if (error instanceof ApiError) {
    // A wrong password is also a 401: only session problems get the "signed out" message.
    if (error.code === "SESSION_EXPIRED" || error.code === "NOT_AUTHENTICATED") {
      return t("common.sessionExpired");
    }
    return error.message;
  }
  return t("common.error");
}

export function Screen({
  children,
  scroll = true,
  onRefresh,
}: {
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh as never}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.fill]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Card({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <View style={styles.card} accessible={Boolean(label)} accessibilityLabel={label}>
      {children}
    </View>
  );
}

export function Button({
  title,
  onPress,
  disabled,
  variant = "primary",
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: "primary" | "outline" | "danger";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && styles.buttonPrimary,
        variant === "outline" && styles.buttonOutline,
        variant === "danger" && styles.buttonDanger,
        (pressed || disabled) && styles.dim,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          variant === "outline" ? styles.buttonTextOutline : styles.buttonTextSolid,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function TextField({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={styles.input}
        {...props}
      />
    </View>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <View style={styles.center} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator size="large" color={colors.blue} />
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export function ErrorState({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.center}>
      <Text accessibilityRole="alert" style={styles.errorText}>
        {message}
      </Text>
      {onRetry ? <Button title={retryLabel} variant="outline" onPress={onRetry} /> : null}
    </View>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <View style={styles.center}>
      <Text style={styles.muted}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.lg, gap: space.lg },
  fill: { flex: 1 },
  heading: { fontSize: font.xl, fontWeight: "700", color: colors.navy },
  muted: { fontSize: font.sm, color: colors.muted, textAlign: "center" },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.xs,
  },
  button: {
    minHeight: touchTarget,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonPrimary: { backgroundColor: colors.blue },
  buttonOutline: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  buttonDanger: { backgroundColor: colors.danger },
  buttonText: { fontSize: font.md, fontWeight: "600" },
  buttonTextSolid: { color: colors.onBrand },
  buttonTextOutline: { color: colors.navy },
  dim: { opacity: 0.6 },
  field: { gap: space.xs },
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
  input: {
    minHeight: touchTarget,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: font.md,
    color: colors.text,
    backgroundColor: colors.card,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xl },
  errorText: { fontSize: font.md, color: colors.danger, textAlign: "center" },
});
