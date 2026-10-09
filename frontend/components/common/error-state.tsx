import { AlertTriangle, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { GENERIC_ERROR_MESSAGE } from "@/services/api-client";

interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title,
  message = GENERIC_ERROR_MESSAGE,
  onRetry,
  className,
}: ErrorStateProps) {
  const { t } = useT();
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center",
        className,
      )}
    >
      <AlertTriangle className="mb-3 size-8 text-destructive" aria-hidden />
      <h3 className="font-semibold">{title ?? t("common.somethingWrong")}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          <RotateCw /> {t("common.tryAgain")}
        </Button>
      ) : null}
    </div>
  );
}
