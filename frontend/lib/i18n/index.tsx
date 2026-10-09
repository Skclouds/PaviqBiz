"use client";

import { Fragment, useCallback, useMemo, useSyncExternalStore, type ReactNode } from "react";

import { INTL_LOCALE, type Locale } from "@/lib/i18n/config";
import { en } from "@/lib/i18n/messages/en";
import { hi } from "@/lib/i18n/messages/hi";
import { mr } from "@/lib/i18n/messages/mr";
import { getServerSnapshot, getSnapshot, setLocale, subscribe } from "@/lib/i18n/store";
import { format, lookup, type MessageKey, type MessageTree, type Vars } from "@/lib/i18n/translate";

export type Key = MessageKey<typeof en>;
export type TFunction = (key: Key, vars?: Vars) => string;

const DICTIONARIES: Record<Locale, MessageTree> = { en, hi, mr };

function useLocaleSnapshot() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useLocale(): Locale {
  return useLocaleSnapshot().locale;
}

/** `t("customers.title")`, `t("sales.items", { count: 3 })`. Falls back to English. */
export function useT(): { t: TFunction; locale: Locale; setLocale: (locale: Locale) => void } {
  const locale = useLocale();
  const plural = useMemo(() => new Intl.PluralRules(INTL_LOCALE[locale]), [locale]);
  const t = useCallback<TFunction>(
    (key, vars) => {
      const message = lookup(DICTIONARIES[locale], key) ?? lookup(en, key) ?? key;
      return format(message, vars, plural);
    },
    [locale, plural],
  );
  return { t, locale, setLocale };
}

/** Re-renders the whole app once when the language is changed (dates and amounts are formatted
 * outside React state), but not on the first load. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const { generation } = useLocaleSnapshot();
  return <Fragment key={generation}>{children}</Fragment>;
}
