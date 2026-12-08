import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { Button, Heading, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { colors, font } from "@/theme";

/** First step after signing up: name the business. Creating it starts the free trial. */
export function CreateBusiness() {
  const { createBusiness, t } = useAuth();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) {
      setError(t("onboard.missing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createBusiness(name);
    } catch (e) {
      setError(errorMessage(e, t));
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Heading>{t("onboard.title")}</Heading>
      <Muted>{t("onboard.subtitle")}</Muted>
      <TextField
        label={t("onboard.name")}
        value={name}
        onChangeText={setName}
        autoComplete="organization"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      {error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Button
        title={busy ? t("onboard.creating") : t("onboard.submit")}
        onPress={() => void submit()}
        disabled={busy}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.danger, fontSize: font.sm },
});
