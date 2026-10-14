"use client";

import Link from "next/link";

import { Logo } from "@/components/layout/logo";
import { SupportContact } from "@/features/marketing/components/support-contact";
import { MARKETING_NAV } from "@/features/marketing/nav";
import { useT } from "@/lib/i18n";

export function SiteFooter() {
  const { t } = useT();
  return (
    <footer className="border-t bg-card">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 text-sm sm:px-6 md:grid-cols-[1.2fr_1fr_1fr]">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs text-muted-foreground">{t("landing.footer.tagline")}</p>
        </div>
        <nav aria-label="Footer" className="space-y-2">
          <p className="font-semibold text-brand-navy">{t("landing.footer.product")}</p>
          <ul className="space-y-2">
            {MARKETING_NAV.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="text-muted-foreground hover:text-foreground">
                  {t(item.labelKey)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-2">
          <p className="font-semibold text-brand-navy">{t("landing.footer.account")}</p>
          <ul className="space-y-2">
            <li>
              <Link href="/signup" className="text-muted-foreground hover:text-foreground">
                {t("landing.nav.start")}
              </Link>
            </li>
            <li>
              <Link href="/login" className="text-muted-foreground hover:text-foreground">
                {t("landing.nav.signIn")}
              </Link>
            </li>
            <li>
              <Link href="/download" className="text-muted-foreground hover:text-foreground">
                {t("landing.nav.download")}
              </Link>
            </li>
          </ul>
          <p className="pt-2 font-semibold text-brand-navy">{t("landing.footer.support")}</p>
          <SupportContact className="text-muted-foreground" showIntro={false} />
        </div>
      </div>
      <div className="border-t">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted-foreground sm:px-6">
          {t("landing.footer.legal")}
        </p>
      </div>
    </footer>
  );
}
