import { router } from "expo-router";

import { Button, Heading, Muted, Screen } from "@/components/ui";
import { useAuth } from "@/lib/auth";

/** Unknown links (e.g. a website page the app doesn't have yet). Reveals nothing about records. */
export default function NotFound() {
  const { t } = useAuth();
  return (
    <Screen scroll={false}>
      <Heading>{t("notFound.title")}</Heading>
      <Muted>{t("account.web")}</Muted>
      <Button title={t("notFound.back")} onPress={() => router.replace("/")} />
    </Screen>
  );
}
