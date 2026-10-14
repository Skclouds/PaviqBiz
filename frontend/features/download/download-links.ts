import { appConfig, publicHttpsUrl } from "@/lib/config";

export type AndroidChannel = "play" | "beta";

export interface DownloadLinks {
  /** The real Play listing or test-build link; null until PaviqLabs configures one. */
  android: { url: string; channel: AndroidChannel } | null;
  /** Where a QR code on a desktop screen should lead (null = show no QR code). */
  qrTarget: string | null;
}

/**
 * What the download page can honestly offer. The QR code points to this website's /download page
 * when the public site address is configured (a phone then gets the right option), otherwise
 * straight to the app listing; never to localhost or an invented address.
 */
export function resolveDownloadLinks(
  config: {
    siteUrl: string;
    androidApp: { url: string; channel: AndroidChannel };
  } = appConfig,
): DownloadLinks {
  const androidUrl = publicHttpsUrl(config.androidApp.url);
  const site = publicHttpsUrl(config.siteUrl);
  return {
    android: androidUrl ? { url: androidUrl, channel: config.androidApp.channel } : null,
    qrTarget: site ? `${site}/download` : androidUrl || null,
  };
}
