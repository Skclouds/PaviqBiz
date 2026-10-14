"use client";

import { CheckCircle2, Globe, MonitorSmartphone, Share, Smartphone } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { DownloadLinks } from "@/features/download/download-links";
import { useInstallState } from "@/features/pwa/install-app";
import { promptInstall } from "@/features/pwa/install-store";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const noop = () => () => undefined;

/** True on an Android phone or tablet (false while rendering on the server). */
export function useIsAndroid(): boolean {
  return useSyncExternalStore(
    noop,
    () => /Android/i.test(navigator.userAgent),
    () => false,
  );
}

export function DownloadView({ links, qr }: { links: DownloadLinks; qr: ReactNode | null }) {
  const { t } = useT();
  const isAndroid = useIsAndroid();
  // On an Android phone with a real app link, the app comes first; otherwise the web app does.
  const androidFirst = isAndroid && links.android !== null;

  const cards = [
    <AndroidCard key="android" links={links} primary={androidFirst} />,
    <WebCard key="web" primary={!androidFirst} />,
    <InstallCard key="install" />,
  ];
  if (!androidFirst) cards.unshift(cards.splice(1, 1)[0]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="max-w-2xl space-y-3">
        <p className="text-sm font-semibold tracking-wide text-brand-blue uppercase">
          {t("landing.download.eyebrow")}
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-brand-navy sm:text-4xl">
          {t("landing.download.title")}
        </h1>
        <p className="text-lg text-muted-foreground">{t("landing.download.intro")}</p>
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_auto]">
        <div className="grid gap-4 md:grid-cols-3">{cards}</div>
        {qr ? (
          <Card className="hidden w-60 items-center gap-3 p-5 text-center lg:flex">
            {qr}
            <p className="text-sm font-medium text-brand-navy">{t("landing.download.qrTitle")}</p>
            <p className="text-xs text-muted-foreground">{t("landing.download.qrHelp")}</p>
          </Card>
        ) : null}
      </div>

      <p className="mt-8 text-sm text-muted-foreground">{t("landing.download.sameData")}</p>
    </div>
  );
}

function CardShell({
  icon: Icon,
  title,
  badge,
  primary,
  children,
}: {
  icon: typeof Globe;
  title: string;
  badge?: ReactNode;
  primary?: boolean;
  children: ReactNode;
}) {
  return (
    <Card className={cn("flex flex-col gap-4 p-5", primary && "border-brand-blue/60 shadow-md")}>
      <div className="flex items-start justify-between gap-2">
        <span className="flex size-10 items-center justify-center rounded-full bg-brand-tint text-brand-blue">
          <Icon className="size-5" aria-hidden />
        </span>
        {badge}
      </div>
      <h2 className="text-lg font-semibold text-brand-navy">{title}</h2>
      {children}
    </Card>
  );
}

function AndroidCard({ links, primary }: { links: DownloadLinks; primary: boolean }) {
  const { t } = useT();
  const android = links.android;
  if (!android) {
    return (
      <CardShell
        icon={Smartphone}
        title={t("landing.download.androidTitle")}
        badge={<Badge variant="secondary">{t("landing.download.comingSoon")}</Badge>}
      >
        <p className="flex-1 text-sm text-muted-foreground">{t("landing.download.androidSoon")}</p>
        <Button asChild variant="outline">
          <Link href="/login">{t("landing.download.useWebInstead")}</Link>
        </Button>
      </CardShell>
    );
  }
  const beta = android.channel === "beta";
  return (
    <CardShell
      icon={Smartphone}
      title={t("landing.download.androidTitle")}
      primary={primary}
      badge={beta ? <Badge variant="outline">{t("landing.download.betaBadge")}</Badge> : null}
    >
      <p className="flex-1 text-sm text-muted-foreground">
        {beta ? t("landing.download.androidBeta") : t("landing.download.androidPlay")}
      </p>
      <Button asChild variant={primary ? "default" : "outline"}>
        <a href={android.url} target="_blank" rel="noopener noreferrer">
          {beta ? t("landing.download.getBeta") : t("landing.download.getPlay")}
        </a>
      </Button>
    </CardShell>
  );
}

function WebCard({ primary }: { primary: boolean }) {
  const { t } = useT();
  return (
    <CardShell icon={Globe} title={t("landing.download.webTitle")} primary={primary}>
      <p className="flex-1 text-sm text-muted-foreground">{t("landing.download.webText")}</p>
      <div className="grid gap-2">
        <Button asChild variant={primary ? "default" : "outline"}>
          <Link href="/login">{t("landing.nav.signIn")}</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href="/signup">{t("landing.nav.start")}</Link>
        </Button>
      </div>
    </CardShell>
  );
}

function InstallCard() {
  const { t } = useT();
  const state = useInstallState();
  const [declined, setDeclined] = useState(false);

  let body: ReactNode;
  if (state === "installed") {
    body = (
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
        {t("landing.download.installed")}
      </p>
    );
  } else if (state === "prompt") {
    body = (
      <>
        <p className="flex-1 text-sm text-muted-foreground">{t("landing.download.installText")}</p>
        <Button variant="outline" onClick={async () => setDeclined(!(await promptInstall()))}>
          {t("landing.download.installButton")}
        </Button>
        {declined ? (
          <p className="text-xs text-muted-foreground">{t("landing.download.installLater")}</p>
        ) : null}
      </>
    );
  } else if (state === "ios") {
    body = (
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Share className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
        {t("landing.download.iosSteps")}
      </p>
    );
  } else {
    body = (
      <>
        <p className="text-sm text-muted-foreground">{t("landing.download.installText")}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>{t("landing.download.manualAndroid")}</li>
          <li>{t("landing.download.manualDesktop")}</li>
          <li>{t("landing.download.manualIos")}</li>
        </ul>
      </>
    );
  }
  return (
    <CardShell icon={MonitorSmartphone} title={t("landing.download.installTitle")}>
      {body}
      <p className="text-xs text-muted-foreground">{t("landing.download.needsInternet")}</p>
    </CardShell>
  );
}
