/**
 * The current language, readable without React (formatting helpers use it) and observable from
 * React (useSyncExternalStore). The choice lives in a cookie so it survives reloads and is the
 * same on the login page; signed-in people also have it saved on their account.
 */
import {
  DEFAULT_LOCALE,
  INTL_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  type Locale,
} from "@/lib/i18n/config";

interface Snapshot {
  locale: Locale;
  /** Increases on every explicit change, so the app can re-render everything once. */
  generation: number;
}

const SERVER_SNAPSHOT: Snapshot = { locale: DEFAULT_LOCALE, generation: 0 };
let snapshot: Snapshot | null = null;
const listeners = new Set<() => void>();

function readCookie(): Locale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`));
  const value = match ? decodeURIComponent(match[1]) : null;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export function getSnapshot(): Snapshot {
  if (snapshot === null) snapshot = { locale: readCookie(), generation: 0 };
  return snapshot;
}

export function getServerSnapshot(): Snapshot {
  return SERVER_SNAPSHOT;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The language in effect right now (English during server rendering). */
export function currentLocale(): Locale {
  return typeof document === "undefined" ? DEFAULT_LOCALE : getSnapshot().locale;
}

export function intlLocale(): string {
  return INTL_LOCALE[currentLocale()];
}

export function setLocale(locale: Locale): void {
  const current = getSnapshot();
  if (typeof document !== "undefined") {
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = INTL_LOCALE[locale].split("-u-")[0];
  }
  if (current.locale === locale) return;
  snapshot = { locale, generation: current.generation + 1 };
  listeners.forEach((listener) => listener());
}

/** Tests only. */
export function resetLocaleStore(): void {
  snapshot = null;
}
