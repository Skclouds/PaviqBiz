import { AlertCircle, IndianRupee, TrendingUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatINR } from "@/utils/format";

// Illustrative figures for the marketing preview only — not real data.
const previewStats = [
  { label: "Today's sales", value: formatINR(48250), icon: TrendingUp },
  { label: "Pending payments", value: formatINR(132600), icon: IndianRupee },
];

const previewRows = [
  { name: "Sharma Traders", amount: formatINR(18500), status: "Paid" },
  { name: "Gupta Kirana Store", amount: formatINR(7200), status: "Partial" },
  { name: "Anand Electricals", amount: formatINR(22550), status: "Pending" },
] as const;

const statusVariant = {
  Paid: "bg-success/10 text-success",
  Partial: "bg-warning/15 text-warning-foreground",
  Pending: "bg-destructive/10 text-destructive",
} as const;

/** Static, decorative dashboard mock for the landing page hero. */
export function HeroPreview() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-md lg:max-w-none">
      <div className="rounded-3xl bg-gradient-to-br from-brand-navy to-brand-navy-light p-4 shadow-2xl sm:p-6">
        <div className="space-y-4 rounded-2xl bg-card p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-brand-navy">Good morning, Priya</p>
            <Badge variant="secondary">Today</Badge>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {previewStats.map(({ label, value, icon: Icon }) => (
              <div key={label} className="rounded-xl bg-brand-tint p-3">
                <Icon className="mb-2 size-4 text-brand-blue" />
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="font-semibold text-brand-navy tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Recent sales</p>
            {previewRows.map((row) => (
              <div
                key={row.name}
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
              >
                <span className="truncate">{row.name}</span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{row.amount}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusVariant[row.status]}`}
                  >
                    {row.status}
                  </span>
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-warning/15 px-3 py-2 text-xs text-warning-foreground">
            <AlertCircle className="size-4 shrink-0" />3 products are running low on stock
          </div>
        </div>
      </div>
    </div>
  );
}
