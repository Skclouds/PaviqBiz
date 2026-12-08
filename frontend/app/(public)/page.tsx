import type { Metadata } from "next";

import { DifferenceSection } from "@/features/marketing/components/difference-section";
import {
  BuiltBy,
  Faq,
  GetTheApp,
  FinalCta,
  GettingStarted,
} from "@/features/marketing/components/closing-sections";
import { Hero } from "@/features/marketing/components/hero";
import { IndiaSection } from "@/features/marketing/components/india-section";
import { PricingSection } from "@/features/marketing/components/pricing-section";
import { ProblemSection } from "@/features/marketing/components/problem-section";
import { TrustSection } from "@/features/marketing/components/trust-section";
import { Walkthrough } from "@/features/marketing/components/walkthrough";
import { appConfig } from "@/lib/config";

const title = "PaviqBiz: GST billing, payments and customers for Indian small businesses";
const description =
  "Sales, GST invoices, payments and dues, collections, stock and expenses in one place. See what needs your attention today and follow up with customers. Free Starter plan.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: appConfig.siteUrl ? { canonical: "/" } : undefined,
  openGraph: {
    type: "website",
    siteName: "PaviqBiz",
    title,
    description,
    locale: "en_IN",
    ...(appConfig.siteUrl ? { url: "/" } : {}),
  },
  twitter: { card: "summary", title, description },
};

// Only facts about the product (no ratings, reviews or prices).
const structuredData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "PaviqBiz",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description,
  inLanguage: ["en-IN", "hi-IN", "mr-IN"],
  publisher: {
    "@type": "Organization",
    name: "PaviqLabs",
    sameAs: [appConfig.contact.linkedin],
    contactPoint: {
      "@type": "ContactPoint",
      telephone: appConfig.contact.phone,
      contactType: "customer support",
      areaServed: "IN",
      availableLanguage: ["en", "hi", "mr"],
    },
  },
  ...(appConfig.siteUrl ? { url: appConfig.siteUrl } : {}),
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        // Built from constants and build-time env. "<" is escaped so no value can ever close
        // the script element early (defence in depth against "</script>" in a config value).
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />
      <Hero />
      <ProblemSection />
      <DifferenceSection />
      <Walkthrough />
      <IndiaSection />
      <TrustSection />
      <BuiltBy />
      <PricingSection />
      <GettingStarted />
      <GetTheApp androidAvailable={appConfig.androidApp.url !== ""} />
      <Faq />
      <FinalCta />
    </>
  );
}
