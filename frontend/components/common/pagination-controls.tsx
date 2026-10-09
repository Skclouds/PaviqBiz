import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PaginationMeta } from "@/types/api";
import { useT } from "@/lib/i18n";

interface PaginationControlsProps {
  pagination: PaginationMeta;
  onPageChange: (page: number) => void;
  /** Noun for the summary, e.g. "customers". */
  itemLabel?: string;
}

export function PaginationControls({
  pagination,
  onPageChange,
  itemLabel = "results",
}: PaginationControlsProps) {
  const { t } = useT();
  const { page, page_size, total, total_pages } = pagination;
  if (total === 0) return null;

  const first = (page - 1) * page_size + 1;
  const last = Math.min(page * page_size, total);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col items-center justify-between gap-3 text-sm sm:flex-row"
    >
      <p className="text-muted-foreground">
        {t("common.showing", { first, last, total, items: itemLabel })}
      </p>
      {total_pages > 1 ? (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
          >
            <ChevronLeft /> {t("common.previous")}
          </Button>
          <span className="text-muted-foreground tabular-nums">
            {page} / {total_pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= total_pages}
          >
            {t("common.next")} <ChevronRight />
          </Button>
        </div>
      ) : null}
    </nav>
  );
}
