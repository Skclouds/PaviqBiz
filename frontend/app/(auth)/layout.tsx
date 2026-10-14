import type { ReactNode } from "react";

import { LanguageSelect } from "@/components/layout/language-switcher";
import { Logo } from "@/components/layout/logo";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center bg-gradient-to-b from-brand-tint to-background px-4 py-12">
      <LanguageSelect className="absolute top-4 right-4 w-auto gap-2 bg-background" />
      <Logo size="lg" className="mb-8" />
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
