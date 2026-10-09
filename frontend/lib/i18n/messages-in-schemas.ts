/**
 * Validation schemas are defined outside React, so they can't translate. They return message
 * *keys* instead ("errors.customerName", or "errors.passwordShort|{\"min\":8}" with values), and
 * the form field translates them when shown. Anything else (e.g. a server message) is shown as is.
 */
import type { Key, TFunction } from "@/lib/i18n";
import type { Vars } from "@/lib/i18n/translate";

export function msg(key: Key, vars?: Vars): string {
  return vars ? `${key}|${JSON.stringify(vars)}` : key;
}

export function translateMessage(t: TFunction, text: string): string {
  if (!text.startsWith("errors.")) return text;
  const [key, json] = text.split("|", 2);
  try {
    return t(key as Key, json ? (JSON.parse(json) as Vars) : undefined);
  } catch {
    return t(key as Key);
  }
}
