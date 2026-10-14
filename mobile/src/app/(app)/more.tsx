import { router, type Href } from "expo-router";

import { ListItem } from "@/components/kit";
import { Heading, Screen } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import type { MessageKey } from "@/lib/i18n";
import { useCan } from "@/lib/permissions";

const MODULES: { href: Href; title: MessageKey; hint: MessageKey; permission: string }[] = [
  { href: "/collections", title: "more.collections", hint: "more.collectionsHint", permission: "collections:view" },
  { href: "/inventory", title: "more.stock", hint: "more.stockHint", permission: "inventory:view" },
  { href: "/expenses", title: "more.expenses", hint: "more.expensesHint", permission: "expenses:create" },
  { href: "/tasks", title: "more.tasks", hint: "more.tasksHint", permission: "tasks:use" },
  { href: "/purchases", title: "more.purchases", hint: "more.purchasesHint", permission: "purchases:view" },
  { href: "/reports", title: "more.reports", hint: "more.reportsHint", permission: "reports:view" },
  { href: "/assistant", title: "more.assistant", hint: "more.assistantHint", permission: "assistant:use" },
];

/** Everything that isn't a daily tab. Only what the person's role can use is listed. */
export default function More() {
  const { t } = useAuth();
  const can = useCan();
  return (
    <Screen>
      <Heading>{t("more.title")}</Heading>
      {MODULES.filter((m) => can(m.permission)).map((m) => (
        <ListItem key={m.title} title={t(m.title)} subtitle={t(m.hint)} onPress={() => router.push(m.href)} />
      ))}
      <ListItem title={t("more.notifications")} subtitle={t("more.notificationsHint")} onPress={() => router.push("/notifications")} />
      <ListItem title={t("account.switchBusiness")} onPress={() => router.push("/business")} />
      <ListItem title={t("account.title")} onPress={() => router.push("/account")} />
    </Screen>
  );
}
