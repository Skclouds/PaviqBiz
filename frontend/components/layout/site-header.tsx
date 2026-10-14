"use client";

import { Menu, Smartphone } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { LanguageSelect } from "@/components/layout/language-switcher";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { MARKETING_NAV } from "@/features/marketing/nav";
import { useT } from "@/lib/i18n";

export function SiteHeader() {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Logo />
        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 lg:flex">
          {MARKETING_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-2 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t(item.labelKey)}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LanguageSelect className="hidden h-9 w-auto gap-1.5 sm:flex" />
          <Button asChild variant="ghost" size="sm" className="hidden md:inline-flex">
            <Link href="/download">
              <Smartphone aria-hidden /> {t("landing.nav.download")}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/login">{t("landing.nav.signIn")}</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/signup">{t("landing.nav.start")}</Link>
          </Button>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label={t("landing.nav.openMenu")}
              >
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72">
              <SheetHeader>
                <SheetTitle>{t("landing.nav.menu")}</SheetTitle>
                <SheetDescription className="sr-only">
                  {t("landing.nav.menuDescription")}
                </SheetDescription>
              </SheetHeader>
              <nav aria-label="Mobile" className="flex flex-col gap-1 px-4">
                {MARKETING_NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="rounded-md px-3 py-2.5 text-base hover:bg-muted"
                  >
                    {t(item.labelKey)}
                  </Link>
                ))}
                <Link
                  href="/download"
                  onClick={() => setOpen(false)}
                  className="rounded-md px-3 py-2.5 text-base hover:bg-muted"
                >
                  {t("landing.nav.download")}
                </Link>
                <div className="mt-4 grid gap-2 border-t pt-4">
                  <LanguageSelect className="w-full gap-2" />
                  <Button asChild variant="outline">
                    <Link href="/login" onClick={() => setOpen(false)}>
                      {t("landing.nav.signIn")}
                    </Link>
                  </Button>
                  <Button asChild>
                    <Link href="/signup" onClick={() => setOpen(false)}>
                      {t("landing.nav.start")}
                    </Link>
                  </Button>
                </div>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
