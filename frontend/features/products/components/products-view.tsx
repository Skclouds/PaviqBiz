"use client";

import {
  Archive,
  ArchiveRestore,
  FileSpreadsheet,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  SearchX,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { SearchBox } from "@/components/common/search-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { ProductFormDialog } from "@/features/products/components/product-form-dialog";
import { useApiResource } from "@/hooks/use-api-resource";
import { useT } from "@/lib/i18n";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { productService } from "@/services/sale-service";
import type { Product } from "@/types/sale";
import { formatINR, formatQuantity } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

const PAGE_SIZE = 20;

export function ProductsView() {
  const { can } = useSession();
  const { t } = useT();
  const canManage = can("products:manage");
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [status, setStatus] = useState<"active" | "archived">("active");
  const [page, setPage] = useState(1);

  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      productService.list({ q: q || undefined, status, page, page_size: PAGE_SIZE }, signal),
    [q, status, page],
  );
  const list = useApiResource(fetchPage);
  const products = list.data?.data ?? [];

  const toggleArchive = async (product: Product) => {
    try {
      if (product.is_archived) await productService.restore(product.id);
      else await productService.archive(product.id);
      toast.success(product.is_archived ? "Product restored" : "Product archived");
      list.reload();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Something went wrong.");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products & services"
        description="What you sell. Picking an item on a sale fills in its price and GST."
        actions={
          canManage ? (
            <>
              <Button variant="outline" asChild>
                <Link href="/import?type=products">
                  <FileSpreadsheet /> {t("imports.button")}
                </Link>
              </Button>
              <ProductFormDialog
                trigger={
                  <Button>
                    <Plus /> Add product
                  </Button>
                }
                onSaved={list.reload}
              />
            </>
          ) : null
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchBox
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search name or SKU"
          aria-label="Search products"
          className="sm:max-w-sm sm:flex-1"
        />
        <Tabs
          value={status}
          onValueChange={(value) => {
            setStatus(value as "active" | "archived");
            setPage(1);
          }}
          className="sm:ml-auto"
        >
          <TabsList>
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="archived">Archived</TabsTrigger>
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
            icon={Package}
            title={status === "archived" ? "No archived products" : "No products yet"}
            description={
              status === "archived"
                ? undefined
                : "Add the items and services you sell to bill them in a couple of taps."
            }
          />
        )
      ) : (
        <div className={cn("space-y-4", list.loading && "opacity-60")}>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Name</TableHead>
                  <TableHead className="hidden sm:table-cell">SKU</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">GST</TableHead>
                  {canManage ? <TableHead className="w-12" /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell className="pl-6">
                      <p className="font-medium text-brand-navy">{product.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {product.kind === "SERVICE" ? "Service" : "Product"} · per {product.unit}
                        {product.track_stock
                          ? ` · ${formatQuantity(product.stock_quantity, product.unit)} in stock`
                          : ""}
                      </p>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {product.sku ?? "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(moneyToNumber(product.price))}
                    </TableCell>
                    <TableCell className="hidden text-right sm:table-cell">
                      {moneyToNumber(product.tax_rate) ? (
                        <Badge variant="secondary">{Number(product.tax_rate)}%</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    {canManage ? (
                      <TableCell>
                        <ProductActions
                          product={product}
                          onSaved={list.reload}
                          onToggleArchive={toggleArchive}
                        />
                      </TableCell>
                    ) : null}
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
    </div>
  );
}

function ProductActions({
  product,
  onSaved,
  onToggleArchive,
}: {
  product: Product;
  onSaved: () => void;
  onToggleArchive: (product: Product) => void;
}) {
  return (
    <div className="flex justify-end">
      <ProductFormDialog
        product={product}
        onSaved={onSaved}
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${product.name}`}>
            <Pencil />
          </Button>
        }
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${product.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onToggleArchive(product)}>
            {product.is_archived ? <ArchiveRestore /> : <Archive />}
            {product.is_archived ? "Restore" : "Archive"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
