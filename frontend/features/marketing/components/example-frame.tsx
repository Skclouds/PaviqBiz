"use client";

import type { ReactNode } from "react";

import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * A window around an illustrative recreation of a PaviqBiz screen. Always labelled: the names
 * and amounts inside are examples, never real customer data.
 */
export function ExampleFrame({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useT();
  return (
    <figure
      className={cn(
        "overflow-hidden rounded-2xl border bg-card shadow-[0_1px_2px_rgb(13_31_79/0.04),0_12px_32px_-12px_rgb(13_31_79/0.18)]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b bg-muted/60 px-4 py-2">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
        </span>
        <span className="truncate text-xs font-medium text-muted-foreground">{title}</span>
        <span className="shrink-0 rounded-full border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          {t("landing.frame.example")}
        </span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </figure>
  );
}
