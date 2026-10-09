"use client";

import {
  AlertTriangle,
  Boxes,
  ClipboardCheck,
  History,
  Minus,
  MoreHorizontal,
  PackageX,
  Plus,
  SearchX,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useLayoutEffect, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/features/auth/session-provider";
import {
  AdjustStockDialog,
  type AdjustTarget,
} from "@/features/inventory/components/adjust-stock-dialog";
import { StockBadge } from "@/features/inventory/components/stock-badge";
import { StockHistorySheet } from "@/features/inventory/components/stock-history-sheet";
import { useApiResource } from "@/hooks/use-api-resource";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { inventoryService } from "@/services/inventory-service";
import type { AdjustMode, StockStatusFilter } from "@/types/inventory";
import type { Product } from "@/types/sale";
import { formatQuantity } from "@/utils/format";

const PAGE_SIZE = 50;

function parseStatus(value: string | null): StockStatusFilter {
  return value === "low" || value === "out" ? value : "all";
}

const EMPTY: Record<StockStatusFilter, { title: string; description?: string }> = {
  all: {
    title: "No stock tracked yet",
    description:
      "Turn on “Track stock” for a product (Products → Edit) and sales will keep its count for you.",
  },
  low: { title: "Nothing is running low", description: "You're well stocked." },
  out: { title: "Nothing is out of stock" },
};

export function InventoryView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // The status lives in the URL, so a low-stock notification (/inventory?status=low) opens
  // the right tab even when this page is already open.
  const status = parseStatus(searchParams.get("status"));
  const { can } = useSession();
  const canAdjust = can("inventory:adjust");
  const canReceive = can("inventory:receive");

  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [adjusting, setAdjusting] = useState<AdjustTarget | null>(null);
  const [history, setHistory] = useState<Product | null>(null);

  // Next.js keeps visited pages alive but hidden; close overlays when this page is hidden.
  useLayoutEffect(
    () => () => {
      setAdjusting(null);
      setHistory(null);
    },
    [],
  );

  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      inventoryService.list(
        {
          q: q || undefined,
          status,
          // Alerts: emptiest first. Everything: alphabetical.
          sort: status === "all" ? "name" : "stock",
          page,
          page_size: PAGE_SIZE,
        },
        signal,
      ),
    [q, status, page],
  );
  const list = useApiResource(fetchPage);
  const summary = useApiResource(inventoryService.summary);
  const products = list.data?.data ?? [];

  const setStatus = (next: StockStatusFilter) => {
    setPage(1);
    router.replace(next === "all" ? pathname : `${pathname}?status=${next}`, { scroll: false });
  };

  const refresh = () => {
    list.reload();
    summary.reload();
  };

  const open = (product: Product, mode: AdjustMode) => setAdjusting({ product, mode });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Stock on hand for the products you track. Sales update it automatically."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Products tracked"
          value={summary.data ? String(summary.data.tracked) : "—"}
          icon={Boxes}
        />
        <StatCard
          label="Low stock"
          value={summary.data ? String(summary.data.low_stock) : "—"}
          icon={AlertTriangle}
          tone={summary.data?.low_stock ? "warning" : "default"}
          hint="At or below the alert level"
        />
        <StatCard
          label="Out of stock"
          value={summary.data ? String(summary.data.out_of_stock) : "—"}
          icon={PackageX}
          tone={summary.data?.out_of_stock ? "danger" : "default"}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchBox
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search name or SKU"
          aria-label="Search stock"
          className="sm:max-w-sm sm:flex-1"
        />
        <Tabs
          value={status}
          onValueChange={(value) => setStatus(value as StockStatusFilter)}
          className="sm:ml-auto"
        >
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="low">Low stock</TabsTrigger>
            <TabsTrigger value="out">Out of stock</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {list.error ? (
        <ErrorState onRetry={list.reload} />
      ) : list.loading && !list.data ? (
        <div className="grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 rounded-xl" />
          ))}
        </div>
      ) : products.length === 0 ? (
        q ? (
          <EmptyState icon={SearchX} title="No products match" />
        ) : (
          <EmptyState
            icon={Boxes}
            title={EMPTY[status].title}
            description={EMPTY[status].description}
            action={
              status === "all" && can("products:manage") ? (
                <Button asChild variant="outline">
                  <Link href="/products">Go to Products</Link>
                </Button>
              ) : undefined
            }
          />
        )
      ) : (
        <div className={cn("space-y-4", list.loading && "opacity-60")}>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Product</TableHead>
                  <TableHead className="text-right">In stock</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Alert at</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell className="pl-6">
                      <p className="font-medium text-brand-navy">{product.name}</p>
                      {product.sku ? (
                        <p className="text-xs text-muted-foreground">{product.sku}</p>
                      ) : null}
                      <StockBadge product={product} className="mt-1 sm:hidden" />
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-semibold tabular-nums",
                        product.is_out_of_stock && "text-destructive",
                      )}
                    >
                      {formatQuantity(product.stock_quantity, product.unit)}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <StockBadge product={product} />
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground tabular-nums md:table-cell">
                      {product.reorder_level ? formatQuantity(product.reorder_level) : "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {canReceive ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => open(product, "add")}
                            aria-label={`Stock received for ${product.name}`}
                          >
                            <Plus /> <span className="hidden lg:inline">Received</span>
                          </Button>
                        ) : null}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`More stock actions for ${product.name}`}
                            >
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {canAdjust ? (
                              <>
                                <DropdownMenuItem onSelect={() => open(product, "remove")}>
                                  <Minus /> Remove stock
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => open(product, "set")}>
                                  <ClipboardCheck /> Set stock count
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                              </>
                            ) : null}
                            <DropdownMenuItem onSelect={() => setHistory(product)}>
                              <History /> Stock history
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {list.data ? (
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              itemLabel="products"
            />
          ) : null}
        </div>
      )}

      <AdjustStockDialog target={adjusting} onClose={() => setAdjusting(null)} onSaved={refresh} />
      <StockHistorySheet product={history} onClose={() => setHistory(null)} />
    </div>
  );
}

export function InventoryPageSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-64" />
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
