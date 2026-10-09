/** Languages of the app (Phase 18). Business data (amounts, dates' digits) stays in Latin digits
 * with Indian grouping, as Indian business software usually does. */
export const LOCALES = ["en", "hi", "mr"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "pb_locale";

/** Each language's own name, so people can find theirs. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  hi: "हिन्दी",
  mr: "मराठी",
};

/** For Intl formatting. "-u-nu-latn" keeps digits Latin (₹1,25,000), not Devanagari. */
export const INTL_LOCALE: Record<Locale, string> = {
  en: "en-IN",
  hi: "hi-IN-u-nu-latn",
  mr: "mr-IN-u-nu-latn",
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}
