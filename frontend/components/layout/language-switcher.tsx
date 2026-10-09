"use client";

import { Check, Languages } from "lucide-react";
import { toast } from "sonner";

import { DropdownMenuItem, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/lib/i18n";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/lib/i18n/config";
import { ApiError } from "@/services/api-client";
import { authService } from "@/services/auth-service";

/** Language items for the account menu: saved on the person's account (and this browser). */
export function LanguageMenuItems() {
  const { t, locale, setLocale } = useT();
  const choose = async (next: Locale) => {
    if (next === locale) return;
    try {
      await authService.updatePreferences({ locale: next });
      setLocale(next);
      toast.success(t("language.saved"));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t("common.somethingWrong"));
    }
  };
  return (
    <>
      <DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Languages className="size-3.5" aria-hidden /> {t("language.label")}
      </DropdownMenuLabel>
      {LOCALES.map((code) => (
        <DropdownMenuItem key={code} lang={code} onSelect={() => void choose(code)}>
          <span className="flex-1">{LOCALE_NAMES[code]}</span>
          {code === locale ? <Check className="text-brand-blue" aria-hidden /> : null}
        </DropdownMenuItem>
      ))}
    </>
  );
}

/** Compact picker for signed-out pages (login, signup): this browser only. */
export function LanguageSelect({ className }: { className?: string }) {
  const { t, locale, setLocale } = useT();
  return (
    <Select value={locale} onValueChange={(value) => setLocale(value as Locale)}>
      <SelectTrigger className={className} aria-label={t("language.label")}>
        <Languages className="size-4" aria-hidden />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LOCALES.map((code) => (
          <SelectItem key={code} value={code} lang={code}>
            {LOCALE_NAMES[code]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
