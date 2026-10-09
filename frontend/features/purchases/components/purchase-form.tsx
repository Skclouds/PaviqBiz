"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, type ComponentProps } from "react";
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
  type UseFormSetValue,
} from "react-hook-form";
import { toast } from "sonner";

import { AsyncCombobox, type ComboboxOption } from "@/components/common/async-combobox";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  emptyPurchaseLine,
  purchaseFormSchema,
  type PurchaseFormValues,
  type PurchaseLineValues,
} from "@/features/purchases/schemas";
import { GST_RATES, PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from "@/features/sales/constants";
import { applyApiErrors } from "@/lib/form-errors";
import { ApiError } from "@/services/api-client";
import { purchaseService, supplierService } from "@/services/purchase-service";
import { productService } from "@/services/sale-service";
import type { Purchase, PurchaseInput } from "@/types/purchase";
import type { PaymentMethod, Product } from "@/types/sale";
import { formatINR, formatQuantity, todayDateOnly } from "@/utils/format";
import { calculateLine, sumLines, type LineAmounts } from "@/utils/money";

const rupees = (paise: bigint) => formatINR(Number(paise) / 100);
const GRID = "lg:grid-cols-[minmax(0,1fr)_6rem_5rem_7rem_6rem_6rem_7rem_2.5rem]";

function toFormValues(purchase: Purchase): PurchaseFormValues {
  return {
    supplier: { id: purchase.supplier.id, label: purchase.supplier.name },
    bill_number: purchase.bill_number ?? "",
    bill_date: purchase.bill_date,
    due_date: purchase.due_date ?? "",
    notes: purchase.notes ?? "",
    payment_method: "",
    payment_amount: "",
    payment_reference: "",
    items: purchase.items.map((item) => ({
      product_id: item.product_id,
      description: item.description,
      unit: item.unit ?? "",
      quantity: item.quantity,
      unit_cost: item.unit_cost,
      discount: Number(item.discount) ? item.discount : "",
      tax_rate: String(Number(item.tax_rate)),
      hsn_code: item.hsn_code ?? "",
    })),
  };
}

function toInput(values: PurchaseFormValues): PurchaseInput {
  return {
    supplier_id: values.supplier!.id,
    bill_number: values.bill_number || null,
    bill_date: values.bill_date,
    due_date: values.due_date || null,
    notes: values.notes,
    items: values.items.map((item) => ({
      product_id: item.product_id,
      description: item.description,
      unit: item.unit,
      quantity: item.quantity,
      unit_cost: item.unit_cost,
      discount: item.discount || "0",
      tax_rate: item.tax_rate,
      hsn_code: item.hsn_code || undefined,
    })),
    payment: values.payment_method
      ? {
          method: values.payment_method as PaymentMethod,
          amount: values.payment_amount || undefined,
          reference: values.payment_reference || undefined,
        }
      : null,
  };
}

const searchSuppliers = async (q: string, signal: AbortSignal) => {
  const page = await supplierService.list(
    { q: q || undefined, sort: "name", page_size: 8 },
    signal,
  );
  return page.data.map((s) => ({
    id: s.id,
    label: s.name,
    description: [s.gstin, s.city].filter(Boolean).join(" · ") || undefined,
    value: s,
  }));
};

const searchProducts = async (
  q: string,
  signal: AbortSignal,
): Promise<ComboboxOption<Product>[]> => {
  const page = await productService.list({ q: q || undefined, page_size: 8 }, signal);
  return page.data.map((p) => ({
    id: p.id,
    label: p.name,
    description: [
      p.cost_price ? `Cost ${formatINR(Number(p.cost_price))} / ${p.unit}` : "Cost not known yet",
      p.track_stock ? `${formatQuantity(p.stock_quantity)} in stock` : null,
    ]
      .filter(Boolean)
      .join(" · "),
    value: p,
  }));
};

interface PurchaseFormProps {
  /** Edit this bill; omit to record a new one. */
  purchase?: Purchase;
  initialSupplier?: { id: string; label: string } | null;
}

export function PurchaseForm({ purchase, initialSupplier = null }: PurchaseFormProps) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<PurchaseFormValues>({
    resolver: zodResolver(purchaseFormSchema),
    defaultValues: purchase
      ? toFormValues(purchase)
      : {
          supplier: initialSupplier,
          bill_number: "",
          bill_date: todayDateOnly(),
          due_date: "",
          notes: "",
          items: [{ ...emptyPurchaseLine }],
          payment_method: "",
          payment_amount: "",
          payment_reference: "",
        },
  });
  const { control, register, handleSubmit, setValue, setError, formState } = form;
  const { errors, isSubmitting } = formState;
  const lines = useFieldArray({ control, name: "items" });

  const createSupplier = useCallback(
    async (name: string) => {
      try {
        const supplier = await supplierService.create({ name });
        setValue("supplier", { id: supplier.id, label: supplier.name }, { shouldValidate: true });
        toast.success(`${supplier.name} added to suppliers`);
      } catch (error) {
        toast.error(error instanceof ApiError ? error.message : "Could not add the supplier.");
      }
    },
    [setValue],
  );

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const input = toInput(values);
      const saved = purchase
        ? await purchaseService.replace(purchase.id, input)
        : await purchaseService.create(input);
      toast.success(purchase ? "Purchase updated" : `Purchase ${saved.display_number} saved`);
      router.push(`/purchases/${saved.id}`);
    } catch (error) {
      if (error instanceof ApiError && Array.isArray(error.details)) {
        for (const detail of error.details as { field: string; message: string }[]) {
          if (detail.field === "supplier_id") detail.field = "supplier";
          if (detail.field === "payment.amount") detail.field = "payment_amount";
        }
      }
      if (error instanceof ApiError && error.code === "PURCHASE_BILL_EXISTS") {
        setError("bill_number", { type: "server", message: error.message });
        return;
      }
      setFormError(
        applyApiErrors(
          error,
          setError,
          (field) =>
            [
              "supplier",
              "bill_number",
              "bill_date",
              "due_date",
              "notes",
              "payment_amount",
            ].includes(field) || /^items\.\d+\.\w+$/.test(field),
        ),
      );
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-6">
      <FormAlert message={formError} />

      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormField
            id="purchase-supplier"
            label="Supplier"
            required
            error={errors.supplier?.message}
            className="sm:col-span-2 lg:col-span-1"
          >
            <Controller
              control={control}
              name="supplier"
              render={({ field }) => (
                <AsyncCombobox
                  id="purchase-supplier"
                  selected={field.value}
                  onSelect={(option) =>
                    field.onChange(option ? { id: option.id, label: option.label } : null)
                  }
                  search={searchSuppliers}
                  placeholder="Choose supplier"
                  searchPlaceholder="Search name or GSTIN…"
                  emptyText="No suppliers found"
                  onCreate={(name) => void createSupplier(name)}
                  createLabel={(q) => `Add new supplier “${q}”`}
                  aria-invalid={Boolean(errors.supplier)}
                />
              )}
            />
          </FormField>
          <FormField
            id="purchase-bill-number"
            label="Supplier's bill no."
            error={errors.bill_number?.message}
          >
            <Input
              id="purchase-bill-number"
              placeholder="As printed on the bill"
              {...fieldAria("purchase-bill-number", errors.bill_number?.message)}
              {...register("bill_number")}
            />
          </FormField>
          <FormField
            id="purchase-date"
            label="Bill date"
            required
            error={errors.bill_date?.message}
          >
            <Input
              id="purchase-date"
              type="date"
              {...fieldAria("purchase-date", errors.bill_date?.message)}
              {...register("bill_date")}
            />
          </FormField>
          <FormField id="purchase-due" label="Pay by" error={errors.due_date?.message}>
            <Input
              id="purchase-due"
              type="date"
              {...fieldAria("purchase-due", errors.due_date?.message)}
              {...register("due_date")}
            />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-brand-navy">Items on the bill</CardTitle>
          <p className="text-sm text-muted-foreground">
            Pick a product to bring it into stock and update its cost. Typed-in lines (e.g. freight)
            are recorded on the bill only.
          </p>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div
            className={`hidden ${GRID} gap-2 px-1 text-xs font-medium text-muted-foreground lg:grid`}
          >
            <span>Item</span>
            <span>HSN/SAC</span>
            <span>Qty</span>
            <span>Rate (₹)</span>
            <span>Discount (₹)</span>
            <span>GST</span>
            <span className="text-right">Amount</span>
            <span />
          </div>
          {lines.fields.map((line, index) => (
            <PurchaseLine
              key={line.id}
              index={index}
              control={control}
              register={register}
              setValue={setValue}
              errors={errors.items?.[index]}
              canRemove={lines.fields.length > 1}
              onRemove={() => lines.remove(index)}
            />
          ))}
          {errors.items?.root?.message || errors.items?.message ? (
            <p className="text-xs text-destructive" role="alert">
              {errors.items?.root?.message ?? errors.items?.message}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => lines.append({ ...emptyPurchaseLine })}
          >
            <Plus /> Add item
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <FormField id="purchase-notes" label="Notes" error={errors.notes?.message}>
          <Textarea
            id="purchase-notes"
            rows={3}
            placeholder="e.g. Delivered by transport, 2 cartons short"
            {...register("notes")}
          />
        </FormField>
        <div className="grid gap-4">
          <TotalsCard control={control} />
          {purchase ? null : (
            <PaidNowFields control={control} register={register} errors={errors} />
          )}
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="animate-spin" /> : null}
          {purchase ? "Save changes" : "Save bill"}
        </Button>
      </div>
    </form>
  );
}

type FormControl = Control<PurchaseFormValues>;

function useLineAmounts(control: FormControl, index: number): LineAmounts | null {
  const [quantity, unitCost, discount, taxRate] = useWatch({
    control,
    name: [
      `items.${index}.quantity`,
      `items.${index}.unit_cost`,
      `items.${index}.discount`,
      `items.${index}.tax_rate`,
    ],
  });
  return calculateLine({ quantity, unitPrice: unitCost, discount, taxRate });
}

interface PurchaseLineProps {
  index: number;
  control: FormControl;
  register: UseFormRegister<PurchaseFormValues>;
  setValue: UseFormSetValue<PurchaseFormValues>;
  errors: FieldErrors<PurchaseLineValues> | undefined;
  canRemove: boolean;
  onRemove: () => void;
}

function PurchaseLine({
  index,
  control,
  register,
  setValue,
  errors,
  canRemove,
  onRemove,
}: PurchaseLineProps) {
  const amounts = useLineAmounts(control, index);
  const [productId, description, unit] = useWatch({
    control,
    name: [`items.${index}.product_id`, `items.${index}.description`, `items.${index}.unit`],
  });
  const id = (field: string) => `items-${index}-${field}`;
  const opts = { shouldValidate: true, shouldDirty: true } as const;

  const setCustomItem = (text: string) => {
    setValue(`items.${index}.product_id`, null, opts);
    setValue(`items.${index}.description`, text, opts);
  };

  const pickProduct = (option: ComboboxOption<Product> | null) => {
    if (!option) {
      setCustomItem("");
      return;
    }
    const product = option.value;
    setValue(`items.${index}.product_id`, product.id, opts);
    setValue(`items.${index}.description`, product.name, opts);
    setValue(`items.${index}.unit`, product.unit, opts);
    // Start from the last known cost (rounded to the paisa); the bill's own rate wins.
    setValue(
      `items.${index}.unit_cost`,
      product.cost_price ? Number(product.cost_price).toFixed(2) : "",
      opts,
    );
    setValue(`items.${index}.tax_rate`, String(Number(product.tax_rate)), opts);
    setValue(`items.${index}.hsn_code`, product.hsn_code ?? "", opts);
  };

  const firstError =
    errors?.description?.message ??
    errors?.quantity?.message ??
    errors?.unit_cost?.message ??
    errors?.discount?.message ??
    errors?.hsn_code?.message ??
    errors?.product_id?.message ??
    errors?.tax_rate?.message;

  return (
    <div className="rounded-xl border p-3 lg:border-0 lg:p-1">
      <div className={`grid grid-cols-2 gap-2 sm:grid-cols-4 ${GRID} lg:items-start`}>
        <div className="col-span-2 sm:col-span-4 lg:col-span-1">
          <label htmlFor={id("item")} className="sr-only">
            Item {index + 1}
          </label>
          <AsyncCombobox<Product>
            id={id("item")}
            selected={
              description ? { id: productId ?? `custom-${index}`, label: description } : null
            }
            onSelect={pickProduct}
            search={searchProducts}
            placeholder="Choose or type an item"
            searchPlaceholder="Search products, or type a custom item…"
            emptyText="No products found"
            onCreate={setCustomItem}
            createLabel={(q) => `Use “${q}” (not stocked)`}
            aria-invalid={Boolean(errors?.description)}
          />
        </div>
        <LabeledInput
          label="HSN/SAC"
          id={id("hsn")}
          invalid={Boolean(errors?.hsn_code)}
          inputMode="numeric"
          placeholder="Optional"
          maxLength={8}
          {...register(`items.${index}.hsn_code`)}
        />
        <LabeledInput
          label="Qty"
          id={id("qty")}
          suffix={unit || undefined}
          invalid={Boolean(errors?.quantity)}
          inputMode="decimal"
          {...register(`items.${index}.quantity`)}
        />
        <LabeledInput
          label="Rate (₹)"
          id={id("cost")}
          invalid={Boolean(errors?.unit_cost)}
          inputMode="decimal"
          placeholder="0.00"
          {...register(`items.${index}.unit_cost`)}
        />
        <LabeledInput
          label="Discount (₹)"
          id={id("discount")}
          invalid={Boolean(errors?.discount)}
          inputMode="decimal"
          placeholder="0"
          {...register(`items.${index}.discount`)}
        />
        <div>
          <label
            htmlFor={id("gst")}
            className="mb-1 block text-xs text-muted-foreground lg:sr-only"
          >
            GST
          </label>
          <Controller
            control={control}
            name={`items.${index}.tax_rate`}
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id={id("gst")} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([...GST_RATES, field.value])].map((rate) => (
                    <SelectItem key={rate} value={rate}>
                      {rate === "0" ? "None" : `${rate}%`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>
        <div className="col-span-2 flex items-center justify-between sm:col-span-3 lg:col-span-1 lg:block lg:pt-2 lg:text-right">
          <span className="text-xs text-muted-foreground lg:hidden">Amount</span>
          <span className="font-medium tabular-nums">{amounts ? rupees(amounts.total) : "—"}</span>
          {amounts && amounts.tax > 0n ? (
            <span className="block text-xs text-muted-foreground tabular-nums max-lg:hidden">
              incl. {rupees(amounts.tax)} GST
            </span>
          ) : null}
        </div>
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRemove}
            disabled={!canRemove}
            aria-label={`Remove item ${index + 1}`}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      {firstError ? (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {firstError}
        </p>
      ) : null}
    </div>
  );
}

function LabeledInput({
  label,
  id,
  invalid,
  suffix,
  ...props
}: ComponentProps<typeof Input> & { label: string; invalid: boolean; suffix?: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-muted-foreground lg:sr-only">
        {label}
        {suffix ? ` (${suffix})` : ""}
      </label>
      <Input id={id} aria-invalid={invalid || undefined} className="tabular-nums" {...props} />
    </div>
  );
}

function TotalsCard({ control }: { control: FormControl }) {
  const items = useWatch({ control, name: "items" });
  const totals = sumLines(
    items.map((item) =>
      calculateLine({
        quantity: item.quantity,
        unitPrice: item.unit_cost,
        discount: item.discount,
        taxRate: item.tax_rate,
      }),
    ),
  );
  return (
    <Card className="gap-0 py-4">
      <CardContent className="grid gap-2 px-5 text-sm">
        <Row label="Subtotal" value={rupees(totals.subtotal)} />
        {totals.discount > 0n ? (
          <Row label="Discount" value={`− ${rupees(totals.discount)}`} />
        ) : null}
        <Row label="GST paid (input)" value={rupees(totals.tax)} />
        <div className="mt-1 flex items-baseline justify-between border-t pt-3">
          <span className="font-medium">Bill total</span>
          <span className="text-xl font-semibold text-brand-navy tabular-nums">
            {rupees(totals.total)}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-muted-foreground">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

const NOT_PAID = "__not_paid__";

/** "Already paid": records a supplier payment together with the new bill. */
function PaidNowFields({
  control,
  register,
  errors,
}: {
  control: FormControl;
  register: UseFormRegister<PurchaseFormValues>;
  errors: FieldErrors<PurchaseFormValues>;
}) {
  const method = useWatch({ control, name: "payment_method" });
  return (
    <Card className="gap-0 py-4">
      <CardContent className="grid gap-3 px-5">
        <FormField id="purchase-payment-method" label="Paid to supplier">
          <Controller
            control={control}
            name="payment_method"
            render={({ field }) => (
              <Select
                value={field.value || NOT_PAID}
                onValueChange={(v) => field.onChange(v === NOT_PAID ? "" : v)}
              >
                <SelectTrigger id="purchase-payment-method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NOT_PAID}>Not paid yet</SelectItem>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      Paid by {PAYMENT_METHOD_LABEL[m].toLowerCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        {method ? (
          <div className="grid grid-cols-2 gap-3">
            <FormField
              id="purchase-payment-amount"
              label="Amount (₹)"
              error={errors.payment_amount?.message}
              hint="Empty = full total"
            >
              <Input
                id="purchase-payment-amount"
                inputMode="decimal"
                placeholder="Full total"
                className="tabular-nums"
                {...fieldAria(
                  "purchase-payment-amount",
                  errors.payment_amount?.message,
                  "Empty = full total",
                )}
                {...register("payment_amount")}
              />
            </FormField>
            <FormField id="purchase-payment-reference" label="Reference">
              <Input
                id="purchase-payment-reference"
                placeholder="Optional"
                {...register("payment_reference")}
              />
            </FormField>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
