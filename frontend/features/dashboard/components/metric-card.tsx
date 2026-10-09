import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Tone = "default" | "success" | "warning" | "danger";

const toneStyles: Record<Tone, string> = {
  default: "bg-brand-tint text-brand-blue",
  success: "bg-success/10 text-success",
  warning: "bg-warning/15 text-warning-foreground",
  danger: "bg-destructive/10 text-destructive",
};

interface MetricCardProps {
  label: string;
  /** undefined while loading. */
  value: string | undefined;
  icon: LucideIcon;
  tone?: Tone;
  /** Percent change vs the comparison period; null = nothing to compare with. */
  change?: number | null;
  /** Whether a rise is good news (sales) or bad news (expenses). */
  higherIsBetter?: boolean;
  comparedWith?: string;
  hint?: string;
}

export function MetricCard({
  label,
  value,
  icon: Icon,
  tone = "default",
  change,
  higherIsBetter = true,
  comparedWith,
  hint,
}: MetricCardProps) {
  const { t } = useT();
  const good = change != null && change !== 0 && change > 0 === higherIsBetter;
  const Arrow = change != null && change < 0 ? ArrowDownRight : ArrowUpRight;

  return (
    <Card className="gap-0 py-5">
      <CardContent className="flex items-start justify-between gap-4 px-5">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          {value === undefined ? (
            <Skeleton className="h-8 w-28" />
          ) : (
            <p className="text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
          )}
          {change !== undefined && value !== undefined ? (
            <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {change === null ? (
                <span>{t("dashboard.nothingToCompare")}</span>
              ) : (
                <>
                  <span
                    className={cn(
                      "inline-flex items-center font-medium",
                      change === 0
                        ? "text-muted-foreground"
                        : good
                          ? "text-success"
                          : "text-destructive",
                    )}
                  >
                    {change !== 0 ? <Arrow className="size-3.5" aria-hidden /> : null}
                    {change > 0 ? "+" : ""}
                    {change}%
                  </span>
                  <span>{t("dashboard.vs", { period: comparedWith ?? "" })}</span>
                </>
              )}
            </p>
          ) : null}
          {hint && value !== undefined ? (
            <p className="text-xs text-muted-foreground">{hint}</p>
          ) : null}
        </div>
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            toneStyles[tone],
          )}
          aria-hidden
        >
          <Icon className="size-5" />
        </span>
      </CardContent>
    </Card>
  );
}
