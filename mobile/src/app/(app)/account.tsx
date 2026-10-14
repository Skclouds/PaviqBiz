import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useState } from "react";

import { Button, Card, Heading, Muted, Screen } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { config } from "@/lib/config";

export default function AccountScreen() {
  const { session, logout, t } = useAuth();
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    await logout(); // clears the secure store and every cached screen, even offline
    router.replace("/login");
  };

  return (
    <Screen>
      <Heading>{t("account.title")}</Heading>
      <Card>
        <Muted>{t("account.signedInAs", { email: session?.user.email ?? "" })}</Muted>
        <Muted>{t("account.language")}</Muted>
      </Card>
      <Button title={t("account.switchBusiness")} variant="outline" onPress={() => router.push("/business")} />
      {config.webUrl ? (
        <Card>
          <Muted>{t("account.web")}</Muted>
          <Button title={t("account.openWeb")} variant="outline" onPress={() => void Linking.openURL(config.webUrl)} />
        </Card>
      ) : null}
      <Button
        title={busy ? t("account.loggingOut") : t("account.logout")}
        variant="danger"
        disabled={busy}
        onPress={() => void signOut()}
      />
    </Screen>
  );
}
