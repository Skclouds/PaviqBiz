import type { ReactNode } from "react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { LandingMain } from "@/features/marketing/components/landing-main";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      <LandingMain>{children}</LandingMain>
      <SiteFooter />
    </>
  );
}
