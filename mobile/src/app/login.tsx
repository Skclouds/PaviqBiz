import { Redirect, router } from "expo-router";
import { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";

import { Button, Heading, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { colors, font } from "@/theme";

export default function Login() {
  const { status, login, t, pendingPath, setPendingPath } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === "signedIn") return <Redirect href="/dashboard" />;

  const submit = async () => {
    if (!email.trim() || !password) {
      setError(t("login.missing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      setPassword(""); // don't keep the password in memory longer than needed
      const next = pendingPath ?? "/dashboard";
      setPendingPath(null);
      router.replace(next as never);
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
          <Image
            source={require("../../assets/icon.png")}
            style={styles.logo}
            accessibilityLabel="PaviqBiz"
          />
          <Heading>{t("login.title")}</Heading>
          <Muted>{t("login.subtitle")}</Muted>
        </View>
        <TextField
          label={t("login.email")}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          returnKeyType="next"
        />
        <TextField
          label={t("login.password")}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        {error ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <Button
          title={busy ? t("login.signingIn") : t("login.submit")}
          onPress={() => void submit()}
          disabled={busy}
        />
        <Muted>{t("login.noAccount")}</Muted>
        <Button title={t("login.createAccount")} variant="outline" onPress={() => router.push("/signup")} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  brand: { alignItems: "center", gap: 8, paddingTop: 24 },
  logo: { width: 88, height: 88 },
  error: { color: colors.danger, fontSize: font.sm },
});
