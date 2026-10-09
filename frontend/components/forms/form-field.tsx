import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n";
import { translateMessage } from "@/lib/i18n/messages-in-schemas";
import { cn } from "@/lib/utils";

interface FormFieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  /** Shown at the end of the label row, e.g. a "Forgot password?" link. */
  action?: ReactNode;
  /** The control. Give it the same `id`, plus aria-invalid / aria-describedby from `fieldAria()`. */
  children: ReactNode;
}

/** ARIA props that connect a control to its FormField hint/error text. */
export function fieldAria(id: string, error?: string, hint?: string) {
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null]
    .filter(Boolean)
    .join(" ");
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy || undefined,
  } as const;
}

export function FormField({
  id,
  label,
  error,
  hint,
  required,
  className,
  action,
  children,
}: FormFieldProps) {
  const { t } = useT();
  return (
    <div className={cn("grid gap-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>
          {label}
          {required ? (
            <span className="text-destructive" aria-hidden>
              *
            </span>
          ) : null}
        </Label>
        {action}
      </div>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive" role="alert">
          {translateMessage(t, error)}
        </p>
      ) : null}
    </div>
  );
}
