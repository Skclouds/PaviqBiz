"use client";

import { ExternalLink, Mail, Phone } from "lucide-react";

import { useApiResource } from "@/hooks/use-api-resource";
import { appConfig } from "@/lib/config";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { publicService } from "@/services/public-service";

/**
 * How to reach PaviqLabs: phone and LinkedIn (lib/config), plus the support email when the
 * server has one configured (BILLING_SUPPORT_EMAIL).
 */
export function SupportContact({
  className,
  linkClassName = "font-medium text-brand-blue underline-offset-4 hover:underline",
  showIntro = true,
}: {
  className?: string;
  linkClassName?: string;
  showIntro?: boolean;
}) {
  const { t } = useT();
  const pricing = useApiResource(publicService.pricing);
  const email = pricing.data?.support_email;
  const { phone, phoneHref, linkedin } = appConfig.contact;
  return (
    <div className={cn("space-y-2", className)}>
      {showIntro ? <p>{t("landing.support.intro")}</p> : null}
      <ul className="space-y-1.5">
        <li className="flex items-center gap-2">
          <Phone className="size-4 shrink-0 opacity-70" aria-hidden />
          <span className="sr-only">{t("landing.support.phone")}: </span>
          <a href={phoneHref} className={cn(linkClassName, "tabular-nums")}>
            {phone}
          </a>
        </li>
        {email ? (
          <li className="flex items-center gap-2">
            <Mail className="size-4 shrink-0 opacity-70" aria-hidden />
            <span className="sr-only">{t("landing.support.email")}: </span>
            <a href={`mailto:${email}`} className={linkClassName}>
              {email}
            </a>
          </li>
        ) : null}
        <li className="flex items-center gap-2">
          <ExternalLink className="size-4 shrink-0 opacity-70" aria-hidden />
          <a href={linkedin} target="_blank" rel="noopener noreferrer" className={linkClassName}>
            {t("landing.support.linkedin")}
            <span className="sr-only"> {t("landing.support.opensNew")}</span>
          </a>
        </li>
      </ul>
    </div>
  );
}
