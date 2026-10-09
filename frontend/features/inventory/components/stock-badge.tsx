import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Product } from "@/types/sale";

type StockState = "out" | "low" | "ok";

const STYLES: Record<StockState, { label: string; className: string }> = {
  out: { label: "Out of stock", className: "bg-destructive/10 text-destructive" },
  low: { label: "Low stock", className: "bg-warning/15 text-warning-foreground" },
  ok: { label: "In stock", className: "bg-success/10 text-success" },
};

export function stockState(product: Pick<Product, "is_out_of_stock" | "is_low_stock">): StockState {
  if (product.is_out_of_stock) return "out";
  return product.is_low_stock ? "low" : "ok";
}

/** Only meaningful for products with track_stock. */
export function StockBadge({ product, className }: { product: Product; className?: string }) {
  const { label, className: tone } = STYLES[stockState(product)];
  return (
    <Badge variant="secondary" className={cn("border-transparent", tone, className)}>
      {label}
    </Badge>
  );
}
