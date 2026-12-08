import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

import { ApiError, GENERIC_ERROR_MESSAGE } from "@/services/api-client";
import type { FieldError } from "@/types/api";

function isFieldErrorList(value: unknown): value is FieldError[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => typeof item === "object" && item !== null && "field" in item && "message" in item,
    )
  );
}

/**
 * Shows API validation errors next to the matching form fields.
 * Returns a message for anything that couldn't be attached to a field (show it as a form error).
 */
export function applyApiErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  /** Field names the form has, or a matcher (e.g. for "items.3.discount" in a field array). */
  fields: readonly Path<T>[] | ((field: string) => boolean),
): string | null {
  if (!(error instanceof ApiError)) return GENERIC_ERROR_MESSAGE;
  const known =
    typeof fields === "function"
      ? fields
      : (field: string) => (fields as readonly string[]).includes(field);

  if (error.code === "VALIDATION_ERROR" && isFieldErrorList(error.details)) {
    let unmatched = false;
    for (const { field, message } of error.details) {
      if (known(field)) {
        setError(field as Path<T>, { type: "server", message });
      } else {
        unmatched = true;
      }
    }
    return unmatched ? error.message : null;
  }
  return error.message;
}

/** Only allow same-site relative redirects (prevents open-redirects via ?next=). */
export function safeNextPath(next: string | null | undefined, fallback = "/dashboard"): string {
  // Browsers silently drop tabs and new lines from URLs ("/\t/evil.example" becomes
  // "//evil.example"), so refuse any control character or backslash outright.
  if (!next || !next.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(next)) {
    return fallback;
  }
  // Final check: resolved against a dummy origin, it must stay on that origin.
  try {
    const base = "https://paviqbiz.invalid";
    const url = new URL(next, base);
    if (url.origin !== base || next.startsWith("//")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
