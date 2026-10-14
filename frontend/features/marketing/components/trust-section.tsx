"use client";

import { FileClock, KeyRound, LifeBuoy, ReceiptText, Users, Vault } from "lucide-react";

import { SupportContact } from "@/features/marketing/components/support-contact";
import { useT, type Key } from "@/lib/i18n";

const POINTS = [
  { icon: Vault, key: "alone" },
  { icon: Users, key: "roles" },
  { icon: FileClock, key: "logged" },
  { icon: KeyRound, key: "staff" },
  { icon: ReceiptText, key: "billing" },
] as const;

export function TrustSection() {
  const { t } = useT();
  return (
    <section
      id="trust"
      aria-labelledby="trust-title"
      className="scroll-mt-20 bg-brand-navy text-white"
    >
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="max-w-3xl space-y-3">
          <p className="text-sm font-semibold tracking-wide text-brand-sky uppercase">
            {t("landing.trust.eyebrow")}
          </p>
          <h2
            id="trust-title"
            className="text-3xl font-bold tracking-tight text-balance sm:text-4xl"
          >
            {t("landing.trust.title")}
          </h2>
          <p className="text-lg text-white/75">{t("landing.trust.intro")}</p>
        </div>
        <div className="mt-12 grid gap-px overflow-hidden rounded-3xl bg-white/10 sm:grid-cols-2 lg:grid-cols-3">
          {POINTS.map(({ icon: Icon, key }) => (
            <div key={key} className="space-y-3 bg-brand-navy p-6">
              <Icon className="size-6 text-brand-sky" aria-hidden />
              <h3 className="font-semibold">{t(`landing.trust.${key}` as Key)}</h3>
              <p className="text-sm leading-relaxed text-white/75">
                {t(`landing.trust.${key}Text` as Key)}
              </p>
            </div>
          ))}
          <div className="space-y-3 bg-brand-navy p-6">
            <LifeBuoy className="size-6 text-brand-sky" aria-hidden />
            <h3 className="font-semibold">{t("landing.trust.help")}</h3>
            <SupportContact
              className="text-sm leading-relaxed text-white/75"
              linkClassName="font-medium text-white underline underline-offset-4"
            />
          </div>
        </div>
        <p className="mt-6 text-sm text-white/60">{t("landing.trust.footnote")}</p>
      </div>
    </section>
  );
}
