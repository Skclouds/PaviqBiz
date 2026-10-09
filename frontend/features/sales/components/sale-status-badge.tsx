import { Badge } from "@/components/ui/badge";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PaymentStatus, SaleStatus } from "@/types/sale";

const STATUS_KEY = {
  UNPAID: "status.unpaid",
  PARTIAL: "status.partial",
  PAID: "status.paid",
} as const;

const STYLES: Record<PaymentStatus, string> = {
  PAID: "bg-success/10 text-success",
  PARTIAL: "bg-warning/15 text-warning-foreground",
  UNPAID: "bg-destructive/10 text-destructive",
};

export function SaleStatusBadge({
  status,
  paymentStatus,
  overdue = false,
  className,
}: {
  status: SaleStatus;
  paymentStatus: PaymentStatus;
  /** Past its due date with money owed: shown instead of Unpaid/Part paid. */
  overdue?: boolean;
  className?: string;
}) {
  const { t } = useT();
  if (status === "CANCELLED") {
    return (
      <Badge variant="outline" className={cn("text-muted-foreground line-through", className)}>
        {t("status.cancelled")}
      </Badge>
    );
  }
  if (overdue) {
    return (
      <Badge variant="destructive" className={className}>
        {t("status.overdue")}
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className={cn("border-transparent", STYLES[paymentStatus], className)}
    >
      {t(STATUS_KEY[paymentStatus])}
    </Badge>
  );
}
