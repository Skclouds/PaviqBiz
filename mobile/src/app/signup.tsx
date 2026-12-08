import { Redirect, router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";

import { Button, Heading, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { colors, font } from "@/theme";

/** New account from the app. The server applies the same rules and limits as the website. */
export default function Signup() {
  const { status, signup, t } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === "signedIn") return <Redirect href="/dashboard" />;

  const submit = async () => {
    if (!fullName.trim() || !email.trim() || !password) {
      setError(t("signup.missing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signup(fullName, email, password);
      setPassword("");
      router.replace("/dashboard"); // no business yet: the dashboard asks for one
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <View style={styles.brand}>
          <Heading>{t("signup.title")}</Heading>
          <Muted>{t("signup.subtitle")}</Muted>
        </View>
        <TextField
          label={t("signup.name")}
          value={fullName}
          onChangeText={setFullName}
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
        />
        <TextField
          label={t("signup.email")}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          returnKeyType="next"
        />
        <TextField
          label={t("signup.password")}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        <Muted>{t("signup.passwordHint")}</Muted>
        {error ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <Button
          title={busy ? t("signup.creating") : t("signup.submit")}
          onPress={() => void submit()}
          disabled={busy}
        />
        <Muted>{t("signup.haveAccount")}</Muted>
        <Button title={t("signup.signIn")} variant="outline" onPress={() => router.replace("/login")} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  brand: { gap: 8, paddingTop: 24 },
  error: { color: colors.danger, fontSize: font.sm },
});
