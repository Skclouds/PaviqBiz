"use client";

import { useApiResource } from "@/hooks/use-api-resource";
import { useT } from "@/lib/i18n";
import { publicService } from "@/services/public-service";

/** The AI assistant, described only as far as this deployment has actually switched it on. */
export function AssistantNote() {
  const { t } = useT();
  const pricing = useApiResource(publicService.pricing);
  if (pricing.data?.assistant_available) {
    return (
      <p className="mt-3 rounded-lg border border-brand-blue/30 bg-brand-tint px-3 py-2 text-sm">
        {t("landing.assistant.available")}
      </p>
    );
  }
  return (
    <p className="mt-3 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
      {t("landing.assistant.soon")}
    </p>
  );
}
