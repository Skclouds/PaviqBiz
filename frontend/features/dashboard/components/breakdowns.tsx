import { HandCoins, Package, ReceiptText, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PAYMENT_METHOD_LABEL } from "@/features/sales/constants";
import type {
  DuesBlock,
  ExpensesBlock,
  PayablesBlock,
  PaymentsBlock,
  TopProduct,
} from "@/types/dashboard";
import { formatINR, formatQuantity } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

interface Row {
  key: string;
  label: ReactNode;
  detail?: ReactNode;
  value: string;
}

/** A ranked list with a thin bar showing each row's share of the largest. */
function RankedList({ rows, barClass }: { rows: Row[]; barClass: string }) {
  const largest = Math.max(...rows.map((r) => moneyToNumber(r.value)), 1);
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">{row.label}</span>
            <span className="shrink-0 tabular-nums">{formatINR(moneyToNumber(row.value))}</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="h-1.5 flex-1 rounded-full bg-muted">
              <div
                className={`h-1.5 rounded-full ${barClass}`}
                style={{ width: `${Math.max(2, (moneyToNumber(row.value) / largest) * 100)}%` }}
              />
            </div>
            {row.detail ? (
              <span className="shrink-0 text-xs text-muted-foreground">{row.detail}</span>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function BreakdownCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-brand-navy">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const viewAll = (href: string) => (
  <Button asChild variant="link" size="sm" className="px-0">
    <Link href={href}>View all</Link>
  </Button>
);

export function TopProductsCard({ products }: { products: TopProduct[] }) {
  return (
    <BreakdownCard title="Best sellers" action={viewAll("/products")}>
      {products.length === 0 ? (
        <EmptyState icon={Package} title="No sales in this period" className="py-6" />
      ) : (
        <RankedList
          barClass="bg-brand-blue"
          rows={products.map((p) => ({
            key: p.product_id ?? p.name,
            label: p.name,
            detail: `${formatQuantity(p.quantity, p.unit ?? undefined)} sold`,
            value: p.revenue,
          }))}
        />
      )}
      {products.length ? (
        <p className="mt-4 text-xs text-muted-foreground">By revenue before GST.</p>
      ) : null}
    </BreakdownCard>
  );
}

export function TopDuesCard({ dues }: { dues: DuesBlock }) {
  return (
    <BreakdownCard title="Who owes you" action={viewAll("/sales?view=due")}>
      {dues.top_customers.length === 0 ? (
        <EmptyState icon={HandCoins} title="Nobody owes you anything" className="py-6" />
      ) : (
        <RankedList
          barClass="bg-warning"
          rows={dues.top_customers.map((c) => ({
            key: c.customer_id ?? "walk-in",
            label: c.customer_id ? (
              <Link href={`/customers/${c.customer_id}`} className="hover:underline">
                {c.name}
              </Link>
            ) : (
              c.name
            ),
            detail: moneyToNumber(c.overdue) ? (
              <span className="text-destructive">
                {formatINR(moneyToNumber(c.overdue))} overdue
              </span>
            ) : undefined,
            value: c.outstanding,
          }))}
        />
      )}
    </BreakdownCard>
  );
}

export function PayablesCard({ payables }: { payables: PayablesBlock }) {
  return (
    <BreakdownCard title="You owe suppliers" action={viewAll("/suppliers")}>
      {payables.top_suppliers.length === 0 ? (
        <EmptyState icon={Truck} title="You don't owe any supplier" className="py-6" />
      ) : (
        <RankedList
          barClass="bg-brand-blue"
          rows={payables.top_suppliers.map((s) => ({
            key: s.supplier_id,
            label: (
              <Link href={`/suppliers/${s.supplier_id}`} className="hover:underline">
                {s.name}
              </Link>
            ),
            detail: moneyToNumber(s.overdue) ? (
              <span className="text-destructive">
                {formatINR(moneyToNumber(s.overdue))} overdue
              </span>
            ) : undefined,
            value: s.owed,
          }))}
        />
      )}
    </BreakdownCard>
  );
}

export function MoneyInCard({ payments }: { payments: PaymentsBlock }) {
  return (
    <BreakdownCard title="Money received by" action={viewAll("/payments")}>
      {payments.by_method.length === 0 ? (
        <EmptyState icon={Wallet} title="No payments in this period" className="py-6" />
      ) : (
        <RankedList
          barClass="bg-success"
          rows={payments.by_method.map((m) => ({
            key: m.method,
            label: PAYMENT_METHOD_LABEL[m.method],
            value: m.total,
          }))}
        />
      )}
    </BreakdownCard>
  );
}

export function MoneyOutCard({ expenses }: { expenses: ExpensesBlock }) {
  return (
    <BreakdownCard title="Where money went" action={viewAll("/expenses")}>
      {expenses.top_categories.length === 0 ? (
        <EmptyState icon={ReceiptText} title="No expenses in this period" className="py-6" />
      ) : (
        <RankedList
          barClass="bg-muted-foreground/60"
          rows={expenses.top_categories.map((c) => ({
            key: c.category_id,
            label: c.name,
            value: c.total,
          }))}
        />
      )}
    </BreakdownCard>
  );
}
