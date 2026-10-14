import type { Metadata } from "next";

import { DownloadView } from "@/features/download/components/download-view";
import { QrCode } from "@/features/download/components/qr-code";
import { resolveDownloadLinks } from "@/features/download/download-links";
import { appConfig } from "@/lib/config";

const title = "Download PaviqBiz: Android app, web app and phone install";
const description =
  "Use PaviqBiz on a computer or phone browser, add it to your home screen, or get the Android app when it's available. Same account and business data everywhere.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: appConfig.siteUrl ? { canonical: "/download" } : undefined,
  openGraph: { type: "website", siteName: "PaviqBiz", title, description, locale: "en_IN" },
};

export default function DownloadPage() {
  const links = resolveDownloadLinks();
  const qr = links.qrTarget ? (
    <>
      <QrCode value={links.qrTarget} label="QR code: open the PaviqBiz download page" />
      <a href={links.qrTarget} className="text-xs break-all text-brand-blue underline">
        {links.qrTarget.replace(/^https:\/\//, "")}
      </a>
    </>
  ) : null;
  return <DownloadView links={links} qr={qr} />;
}
