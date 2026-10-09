"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSession } from "@/features/auth/session-provider";
import { GST_RATES } from "@/features/sales/constants";
import { applyApiErrors } from "@/lib/form-errors";
import { ApiError } from "@/services/api-client";
import { productService } from "@/services/sale-service";
import type { Product, ProductInput } from "@/types/sale";
import { formatQuantity } from "@/utils/format";
import { parseScaled } from "@/utils/money";

const money = (label: string) =>
  z
    .string()
    .trim()
    .refine((v) => parseScaled(v, 2) !== null, `Enter a valid ${label} (up to 2 decimals)`);

const optionalQuantity = z
  .string()
  .trim()
  .refine((v) => v === "" || parseScaled(v, 3) !== null, "Enter a number (up to 3 decimals)");

const productSchema = z.object({
  name: z.string().trim().min(2, "Please enter a name").max(120),
  kind: z.enum(["PRODUCT", "SERVICE"]),
  sku: z.string().trim().max(40),
  unit: z.string().trim().max(20),
  price: money("price"),
  tax_rate: z.string(),
  hsn_code: z
    .string()
    .trim()
    .refine((v) => v === "" || /^(\d{4}|\d{6}|\d{8})$/.test(v), "HSN/SAC code is 4, 6 or 8 digits"),
  track_stock: z.boolean(),
  reorder_level: optionalQuantity,
  opening_stock: optionalQuantity,
  cost_price: z
    .string()
    .trim()
    .refine((v) => v === "" || parseScaled(v, 4) !== null, "Enter an amount (up to 4 decimals)"),
});

type ProductValues = z.infer<typeof productSchema>;
const FIELDS = [
  "name",
  "kind",
  "sku",
  "unit",
  "price",
  "tax_rate",
  "hsn_code",
  "track_stock",
  "reorder_level",
  "opening_stock",
  "cost_price",
] as const;

const empty: ProductValues = {
  name: "",
  kind: "PRODUCT",
  sku: "",
  unit: "pcs",
  price: "",
  tax_rate: "0",
  hsn_code: "",
  track_stock: false,
  reorder_level: "",
  opening_stock: "",
  cost_price: "",
};

function toValues(p: Product): ProductValues {
  return {
    name: p.name,
    kind: p.kind,
    sku: p.sku ?? "",
    unit: p.unit,
    price: p.price,
    tax_rate: String(Number(p.tax_rate)),
    hsn_code: p.hsn_code ?? "",
    track_stock: p.track_stock,
    reorder_level: p.reorder_level ?? "",
    opening_stock: "",
    cost_price: p.cost_price ?? "",
  };
}

/** Services never track stock; opening stock is only sent when creating. The cost price is
 * only sent by people allowed to set it (owners). */
function toInput(values: ProductValues, isNew: boolean, canSetCost: boolean): ProductInput {
  const { opening_stock, reorder_level, track_stock, cost_price, ...rest } = values;
  const tracks = values.kind === "PRODUCT" && track_stock;
  return {
    ...rest,
    track_stock: tracks,
    reorder_level: tracks && reorder_level ? reorder_level : null,
    ...(isNew && tracks && opening_stock ? { opening_stock } : {}),
    ...(canSetCost && (cost_price || !isNew) ? { cost_price: cost_price || null } : {}),
  };
}

interface ProductFormDialogProps {
  trigger: ReactNode;
  product?: Product;
  onSaved: (product: Product) => void;
}

export function ProductFormDialog({ trigger, product, onSaved }: ProductFormDialogProps) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const canSetCost = useSession().can("purchases:manage");
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProductValues>({ resolver: zodResolver(productSchema), defaultValues: empty });
  const kind = useWatch({ control, name: "kind" });
  const trackStock = useWatch({ control, name: "track_stock" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const saved = product
        ? await productService.update(product.id, toInput(values, false, canSetCost))
        : await productService.create(toInput(values, true, canSetCost));
      toast.success(product ? "Product updated" : `${saved.name} added`);
      setOpen(false);
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiError && error.code === "PRODUCT_SKU_EXISTS") {
        setError("sku", { type: "server", message: error.message });
        return;
      }
      setFormError(applyApiErrors(error, setError, FIELDS));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          reset(product ? toValues(product) : empty);
          setFormError(null);
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{product ? "Edit product" : "Add a product or service"}</DialogTitle>
            <DialogDescription>
              Prices are before GST. Changing a price never changes past sales.
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={formError} />

          <FormField id="product-name" label="Name" required error={errors.name?.message}>
            <Input
              id="product-name"
              autoFocus
              {...fieldAria("product-name", errors.name?.message)}
              {...register("name")}
            />
          </FormField>

          <div className="grid grid-cols-2 gap-4">
            <FormField id="product-kind" label="Type" error={errors.kind?.message}>
              <Controller
                control={control}
                name="kind"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="product-kind" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PRODUCT">Product</SelectItem>
                      <SelectItem value="SERVICE">Service</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <FormField
              id="product-unit"
              label="Unit"
              error={errors.unit?.message}
              hint="pcs, kg, box, hr…"
            >
              <Input id="product-unit" {...register("unit")} />
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField
              id="product-price"
              label="Price (₹, before GST)"
              required
              error={errors.price?.message}
            >
              <Input
                id="product-price"
                inputMode="decimal"
                placeholder="0.00"
                {...fieldAria("product-price", errors.price?.message)}
                {...register("price")}
              />
            </FormField>
            <FormField id="product-tax" label="GST" error={errors.tax_rate?.message}>
              <Controller
                control={control}
                name="tax_rate"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="product-tax" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GST_RATES.map((rate) => (
                        <SelectItem key={rate} value={rate}>
                          {rate === "0" ? "No GST" : `${rate}%`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField id="product-sku" label="SKU / code" error={errors.sku?.message}>
              <Input
                id="product-sku"
                {...fieldAria("product-sku", errors.sku?.message)}
                {...register("sku")}
              />
            </FormField>
            <FormField id="product-hsn" label="HSN / SAC" error={errors.hsn_code?.message}>
              <Input
                id="product-hsn"
                inputMode="numeric"
                {...fieldAria("product-hsn", errors.hsn_code?.message)}
                {...register("hsn_code")}
              />
            </FormField>
          </div>

          {canSetCost ? (
            <FormField
              id="product-cost"
              label="Cost price (₹)"
              error={errors.cost_price?.message}
              hint="What one unit costs you, before GST if you claim GST credit. Purchase bills keep it up to date; only owners see it."
            >
              <Input
                id="product-cost"
                inputMode="decimal"
                placeholder="Not known"
                {...fieldAria("product-cost", errors.cost_price?.message)}
                {...register("cost_price")}
              />
            </FormField>
          ) : null}

          {kind === "PRODUCT" ? (
            <fieldset className="grid gap-4 rounded-xl border p-4">
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-brand-blue"
                  {...register("track_stock")}
                />
                <span>
                  <span className="font-medium">Track stock</span>
                  <span className="block text-muted-foreground">
                    Sales take it out of stock automatically; you&apos;re alerted when it runs low.
                  </span>
                </span>
              </label>
              {trackStock ? (
                <div className="grid grid-cols-2 gap-4">
                  {product ? (
                    <div className="space-y-1 text-sm">
                      <p className="font-medium">In stock</p>
                      <p className="tabular-nums">
                        {product.track_stock
                          ? formatQuantity(product.stock_quantity, product.unit)
                          : "Starts at 0"}
                      </p>
                      <p className="text-xs text-muted-foreground">Change it from Inventory.</p>
                    </div>
                  ) : (
                    <FormField
                      id="product-opening"
                      label="Opening stock"
                      error={errors.opening_stock?.message}
                      hint="How many you have now"
                    >
                      <Input
                        id="product-opening"
                        inputMode="decimal"
                        placeholder="0"
                        {...fieldAria("product-opening", errors.opening_stock?.message)}
                        {...register("opening_stock")}
                      />
                    </FormField>
                  )}
                  <FormField
                    id="product-reorder"
                    label="Alert me at"
                    error={errors.reorder_level?.message}
                    hint="Low-stock level (optional)"
                  >
                    <Input
                      id="product-reorder"
                      inputMode="decimal"
                      placeholder="e.g. 5"
                      {...fieldAria("product-reorder", errors.reorder_level?.message)}
                      {...register("reorder_level")}
                    />
                  </FormField>
                </div>
              ) : null}
            </fieldset>
          ) : null}

          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              {product ? "Save changes" : "Add product"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
