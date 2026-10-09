"use client";

import { cn } from "@/lib/utils";
import type { ExpenseSummary } from "@/types/expense";
import { formatINR } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

interface CategoryBreakdownProps {
  summary: ExpenseSummary;
  selectedId?: string;
  onSelect: (categoryId: string | undefined) => void;
}

/**
 * Ranked horizontal bars: where the money went. One hue (a single series, so no legend);
 * every row carries its name, amount and share as text, so the bars are never the only
 * way to read a value. Clicking a row filters the expense list to that category.
 */
export function CategoryBreakdown({ summary, selectedId, onSelect }: CategoryBreakdownProps) {
  const total = moneyToNumber(summary.total);
  const max = Math.max(...summary.by_category.map((c) => moneyToNumber(c.total)), 1);

  return (
    <ul className="grid gap-1" aria-label="Spending by category">
      {summary.by_category.map((row) => {
        const amount = moneyToNumber(row.total);
        const share = total ? Math.round((amount / total) * 100) : 0;
        const selected = selectedId === row.category_id;
        const label = `${row.name}: ${formatINR(amount)}, ${share}% of spending, ${row.count} expense${row.count === 1 ? "" : "s"}`;
        return (
          <li key={row.category_id}>
            <button
              type="button"
              onClick={() => onSelect(selected ? undefined : row.category_id)}
              aria-pressed={selected}
              aria-label={label}
              className={cn(
                "group relative grid w-full grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
                selected && "bg-accent",
              )}
            >
              <span className="truncate">{row.name}</span>
              <span className="h-2 rounded-full bg-muted" aria-hidden>
                <span
                  className="block h-2 rounded-full bg-brand-blue"
                  style={{ width: `${Math.max((amount / max) * 100, 2)}%` }}
                />
              </span>
              <span className="text-right tabular-nums">
                <span className="font-medium">{formatINR(amount)}</span>
                <span className="ml-2 inline-block w-9 text-xs text-muted-foreground">
                  {share}%
                </span>
              </span>
              {/* Hover / keyboard-focus tooltip with the count. */}
              <span
                role="tooltip"
                className="pointer-events-none absolute -top-8 left-1/2 z-10 hidden -translate-x-1/2 rounded-md bg-foreground px-2 py-1 text-xs whitespace-nowrap text-background shadow group-hover:block group-focus-visible:block"
              >
                {row.count} expense{row.count === 1 ? "" : "s"} · {share}% of spending
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
