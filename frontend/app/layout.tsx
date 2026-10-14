import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Devanagari } from "next/font/google";

import { Toaster } from "@/components/ui/sonner";
import { appConfig } from "@/lib/config";
import { I18nProvider } from "@/lib/i18n";
import { ServiceWorkerRegistration } from "@/features/pwa/service-worker-registration";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Hindi and Marathi (Phase 18): a proper Devanagari face instead of whatever the device falls
// back to. Only downloaded by the browser when Devanagari text is on the page.
const devanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  ...(appConfig.siteUrl ? { metadataBase: new URL(appConfig.siteUrl) } : {}),
  title: {
    default: "PaviqBiz — Run your business from one place",
    template: "%s · PaviqBiz",
  },
  description:
    "Sales, GST invoices, payments, collections, stock and expenses for small Indian businesses. By PaviqLabs.",
  applicationName: "PaviqBiz",
  appleWebApp: { capable: true, title: "PaviqBiz", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0d1f4f",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-IN"
      className={`${geistSans.variable} ${geistMono.variable} ${devanagari.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans">
        <I18nProvider>{children}</I18nProvider>
        <Toaster theme="light" richColors position="top-center" />
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
