"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, type ComponentProps } from "react";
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
import { exceedsStock } from "@/features/inventory/stock-math";
import { GST_RATES, PAYMENT_METHODS } from "@/features/sales/constants";
import {
  emptyLine,
  saleFormSchema,
  type SaleFormValues,
  type SaleLineValues,
} from "@/features/sales/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { useT, type TFunction } from "@/lib/i18n";
import { translateMessage } from "@/lib/i18n/messages-in-schemas";
import { ApiError } from "@/services/api-client";
import { customerService } from "@/services/customer-service";
import { productService, saleService } from "@/services/sale-service";
import type { PaymentMethod, Product, Sale, SaleInput } from "@/types/sale";
import { formatINR, formatQuantity, todayDateOnly } from "@/utils/format";
import { calculateLine, sumLines, type LineAmounts } from "@/utils/money";
import { GST_STATE_OPTIONS } from "@/utils/india";
import { formatPhone } from "@/utils/phone";

const AUTO_PLACE = "auto";

const rupees = (paise: bigint) => formatINR(Number(paise) / 100);

function toFormValues(sale: Sale): SaleFormValues {
  return {
    payment_method: "",
    payment_amount: "",
    payment_reference: "",
    customer: sale.customer ? { id: sale.customer.id, label: sale.customer.name } : null,
    sale_date: sale.sale_date,
    due_date: sale.due_date ?? "",
    place_of_supply: sale.place_of_supply ?? "",
    notes: sale.notes ?? "",
    items: sale.items.map((item) => ({
      product_id: item.product_id,
      description: item.description,
      unit: item.unit ?? "",
      quantity: item.quantity,
      unit_price: item.unit_price,
      discount: Number(item.discount) ? item.discount : "",
      tax_rate: String(Number(item.tax_rate)),
      hsn_code: item.hsn_code ?? "",
    })),
  };
}

function toInput(values: SaleFormValues): SaleInput {
  return {
    customer_id: values.customer?.id ?? null,
    sale_date: values.sale_date,
    due_date: values.due_date || null,
    place_of_supply: values.place_of_supply || null,
    notes: values.notes,
    // Always send the line's own values: they are what the user saw and checked.
    items: values.items.map((item) => ({
      product_id: item.product_id,
      description: item.description,
      unit: item.unit,
      quantity: item.quantity,
      unit_price: item.unit_price,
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

const searchCustomers = async (q: string, signal: AbortSignal) => {
  const page = await customerService.list(
    { q: q || undefined, sort: "name", page_size: 8 },
    signal,
  );
  return page.data.map((c) => ({
    id: c.id,
    label: c.name,
    description: [formatPhone(c.phone), c.city].filter(Boolean).join(" · ") || undefined,
    value: c,
  }));
};

const productSearch =
  (t: TFunction) =>
  async (q: string, signal: AbortSignal): Promise<ComboboxOption<Product>[]> => {
    const page = await productService.list({ q: q || undefined, page_size: 8 }, signal);
    return page.data.map((p) => ({
      id: p.id,
      label: p.name,
      description: [
        `${formatINR(Number(p.price))} / ${p.unit}`,
        Number(p.tax_rate) ? `${Number(p.tax_rate)}% GST` : null,
        p.track_stock ? t("sales.form.inStock", { qty: formatQuantity(p.stock_quantity) }) : null,
      ]
        .filter(Boolean)
        .join(" · "),
      value: p,
    }));
  };

interface SaleFormProps {
  /** Edit this sale; omit to create a new one. */
  sale?: Sale;
  /** Pre-selected customer for a new sale (e.g. from the customer page). */
  initialCustomer?: { id: string; label: string } | null;
}

export function SaleForm({ sale, initialCustomer = null }: SaleFormProps) {
  const router = useRouter();
  const { t } = useT();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<SaleFormValues>({
    resolver: zodResolver(saleFormSchema),
    defaultValues: sale
      ? toFormValues(sale)
      : {
          customer: initialCustomer,
          sale_date: todayDateOnly(),
          due_date: "",
          place_of_supply: "",
          notes: "",
          items: [{ ...emptyLine }],
          payment_method: "",
          payment_amount: "",
          payment_reference: "",
        },
  });
  const { control, register, handleSubmit, setValue, setError, formState } = form;
  const { errors, isSubmitting } = formState;
  const lines = useFieldArray({ control, name: "items" });

  const createCustomer = useCallback(
    async (name: string) => {
      try {
        const customer = await customerService.create({ name });
        setValue("customer", { id: customer.id, label: customer.name }, { shouldValidate: true });
        toast.success(t("sales.form.customerAdded", { name: customer.name }));
      } catch (error) {
        toast.error(error instanceof ApiError ? error.message : t("sales.form.customerAddFailed"));
      }
    },
    [setValue, t],
  );

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const input = toInput(values);
      const saved = sale
        ? await saleService.replace(sale.id, input)
        : await saleService.create(input);
      toast.success(
        sale ? t("sales.form.updated") : t("sales.form.saved", { number: saved.display_number }),
      );
      router.push(`/sales/${saved.id}`);
    } catch (error) {
      // The API calls the customer field "customer_id"; the form calls it "customer".
      if (error instanceof ApiError && Array.isArray(error.details)) {
        for (const detail of error.details as { field: string; message: string }[]) {
          if (detail.field === "customer_id") detail.field = "customer";
          if (detail.field === "payment.amount") detail.field = "payment_amount";
        }
      }
      setFormError(
        applyApiErrors(
          error,
          setError,
          (field) =>
            ["customer", "sale_date", "due_date", "notes", "payment_amount"].includes(field) ||
            /^items\.\d+\.\w+$/.test(field),
        ),
      );
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-6">
      <FormAlert message={formError} />

      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <FormField
            id="sale-customer"
            label={t("sales.form.customer")}
            error={errors.customer?.message}
            className="sm:col-span-3 lg:col-span-1"
            hint={t("sales.form.walkInHint")}
          >
            <Controller
              control={control}
              name="customer"
              render={({ field }) => (
                <AsyncCombobox
                  id="sale-customer"
                  selected={field.value}
                  onSelect={(option) => {
                    field.onChange(option ? { id: option.id, label: option.label } : null);
                    // A different customer can mean a different place of supply.
                    setValue("place_of_supply", "", { shouldDirty: true });
                  }}
                  search={searchCustomers}
                  placeholder={t("sales.form.walkInPlaceholder")}
                  searchPlaceholder={t("sales.form.searchCustomers")}
                  emptyText={t("sales.form.noCustomers")}
                  onCreate={(name) => void createCustomer(name)}
                  createLabel={(q) => t("sales.form.addCustomer", { name: q })}
                  clearable
                />
              )}
            />
          </FormField>
          <FormField
            id="sale-date"
            label={t("sales.form.saleDate")}
            required
            error={errors.sale_date?.message}
          >
            <Input
              id="sale-date"
              type="date"
              {...fieldAria("sale-date", errors.sale_date?.message)}
              {...register("sale_date")}
            />
          </FormField>
          <FormField id="sale-due" label={t("sales.form.dueBy")} error={errors.due_date?.message}>
            <Input
              id="sale-due"
              type="date"
              {...fieldAria("sale-due", errors.due_date?.message)}
              {...register("due_date")}
            />
          </FormField>
          <FormField
            id="sale-pos"
            label={t("sales.form.placeOfSupply")}
            hint={t("sales.form.placeHint")}
            error={errors.place_of_supply?.message}
          >
            <Controller
              control={control}
              name="place_of_supply"
              render={({ field }) => (
                <Select
                  value={field.value || AUTO_PLACE}
                  onValueChange={(v) => field.onChange(v === AUTO_PLACE ? "" : v)}
                >
                  <SelectTrigger id="sale-pos" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO_PLACE}>{t("sales.form.automatic")}</SelectItem>
                    {GST_STATE_OPTIONS.map((s) => (
                      <SelectItem key={s.code} value={s.code}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-brand-navy">{t("sales.form.items")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="hidden grid-cols-[minmax(0,1fr)_6rem_5rem_7rem_6rem_6rem_7rem_2.5rem] gap-2 px-1 text-xs font-medium text-muted-foreground lg:grid">
            <span>{t("sales.form.item")}</span>
            <span>{t("sales.form.hsn")}</span>
            <span>{t("sales.form.qty")}</span>
            <span>{t("sales.form.rate")}</span>
            <span>{t("sales.form.discount")}</span>
            <span>{t("sales.form.gst")}</span>
            <span className="text-right">{t("sales.form.amount")}</span>
            <span />
          </div>
          {lines.fields.map((line, index) => (
            <SaleLine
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
              {translateMessage(t, errors.items?.root?.message ?? errors.items?.message ?? "")}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => lines.append({ ...emptyLine })}
          >
            <Plus /> {t("sales.form.addItem")}
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <FormField id="sale-notes" label={t("common.notes")} error={errors.notes?.message}>
          <Textarea
            id="sale-notes"
            rows={3}
            placeholder={t("sales.form.notesPlaceholder")}
            {...register("notes")}
          />
        </FormField>
        <div className="grid gap-4">
          <TotalsCard control={control} />
          {sale ? null : <PaymentNowFields control={control} register={register} errors={errors} />}
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="animate-spin" /> : null}
          {sale ? t("common.saveChanges") : t("sales.form.saveSale")}
        </Button>
      </div>
    </form>
  );
}

type FormControl = Control<SaleFormValues>;

function useLineAmounts(control: FormControl, index: number): LineAmounts | null {
  const [quantity, unitPrice, discount, taxRate] = useWatch({
    control,
    name: [
      `items.${index}.quantity`,
      `items.${index}.unit_price`,
      `items.${index}.discount`,
      `items.${index}.tax_rate`,
    ],
  });
  return calculateLine({ quantity, unitPrice, discount, taxRate });
}

interface SaleLineProps {
  index: number;
  control: FormControl;
  register: UseFormRegister<SaleFormValues>;
  setValue: UseFormSetValue<SaleFormValues>;
  errors: FieldErrors<SaleLineValues> | undefined;
  canRemove: boolean;
  onRemove: () => void;
}

function SaleLine({
  index,
  control,
  register,
  setValue,
  errors,
  canRemove,
  onRemove,
}: SaleLineProps) {
  const amounts = useLineAmounts(control, index);
  const { t } = useT();
  const searchProducts = useMemo(() => productSearch(t), [t]);
  const [productId, description, unit, quantity] = useWatch({
    control,
    name: [
      `items.${index}.product_id`,
      `items.${index}.description`,
      `items.${index}.unit`,
      `items.${index}.quantity`,
    ],
  });
  // Stock of the product picked on this line (only known for picks made in this form).
  const [pickedStock, setPickedStock] = useState<{ productId: string; stock: string } | null>(null);
  const shortOfStock =
    pickedStock !== null &&
    pickedStock.productId === productId &&
    exceedsStock(pickedStock.stock, quantity);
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
    setValue(`items.${index}.unit_price`, product.price, opts);
    setValue(`items.${index}.tax_rate`, String(Number(product.tax_rate)), opts);
    setValue(`items.${index}.hsn_code`, product.hsn_code ?? "", opts);
    setPickedStock(
      product.track_stock ? { productId: product.id, stock: product.stock_quantity } : null,
    );
  };

  const firstError =
    errors?.description?.message ??
    errors?.quantity?.message ??
    errors?.unit_price?.message ??
    errors?.discount?.message ??
    errors?.hsn_code?.message ??
    errors?.product_id?.message ??
    errors?.tax_rate?.message;

  return (
    <div className="rounded-xl border p-3 lg:border-0 lg:p-1">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-[minmax(0,1fr)_6rem_5rem_7rem_6rem_6rem_7rem_2.5rem] lg:items-start">
        <div className="col-span-2 sm:col-span-4 lg:col-span-1">
          <label htmlFor={id("item")} className="sr-only">
            {t("sales.form.itemN", { n: index + 1 })}
          </label>
          <AsyncCombobox<Product>
            id={id("item")}
            selected={
              description ? { id: productId ?? `custom-${index}`, label: description } : null
            }
            onSelect={pickProduct}
            search={searchProducts}
            placeholder={t("sales.form.chooseItem")}
            searchPlaceholder={t("sales.form.searchProducts")}
            emptyText={t("sales.form.noProducts")}
            onCreate={setCustomItem}
            createLabel={(q) => t("sales.form.customItem", { name: q })}
            aria-invalid={Boolean(errors?.description)}
          />
        </div>
        <LabeledInput
          label={t("sales.form.hsn")}
          id={id("hsn")}
          invalid={Boolean(errors?.hsn_code)}
          inputMode="numeric"
          placeholder={t("common.optional")}
          maxLength={8}
          {...register(`items.${index}.hsn_code`)}
        />
        <LabeledInput
          label={t("sales.form.qty")}
          id={id("qty")}
          suffix={unit || undefined}
          invalid={Boolean(errors?.quantity)}
          inputMode="decimal"
          {...register(`items.${index}.quantity`)}
        />
        <LabeledInput
          label={t("sales.form.rate")}
          id={id("price")}
          invalid={Boolean(errors?.unit_price)}
          inputMode="decimal"
          placeholder="0.00"
          {...register(`items.${index}.unit_price`)}
        />
        <LabeledInput
          label={t("sales.form.discount")}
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
            {t("sales.form.gst")}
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
                  {/* Keep a non-standard rate (e.g. from an old product) selectable. */}
                  {[...new Set([...GST_RATES, field.value])].map((rate) => (
                    <SelectItem key={rate} value={rate}>
                      {rate === "0" ? t("sales.form.noGst") : `${rate}%`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>
        <div className="col-span-2 flex items-center justify-between sm:col-span-3 lg:col-span-1 lg:block lg:pt-2 lg:text-right">
          <span className="text-xs text-muted-foreground lg:hidden">{t("sales.form.amount")}</span>
          <span className="font-medium tabular-nums">{amounts ? rupees(amounts.total) : "—"}</span>
          {amounts && amounts.tax > 0n ? (
            <span className="block text-xs text-muted-foreground tabular-nums max-lg:hidden">
              {t("sales.form.inclGst", { amount: rupees(amounts.tax) })}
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
            aria-label={t("sales.form.removeItem", { n: index + 1 })}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      {firstError ? (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {translateMessage(t, firstError)}
        </p>
      ) : shortOfStock && pickedStock ? (
        // A warning, not an error: the shop may have stock that isn't recorded yet.
        <p className="mt-1 text-xs text-warning-foreground" role="status">
          {t("sales.form.lowStock", { qty: formatQuantity(pickedStock.stock, unit) })}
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
  const { t } = useT();
  const totals = sumLines(
    items.map((item) =>
      calculateLine({
        quantity: item.quantity,
        unitPrice: item.unit_price,
        discount: item.discount,
        taxRate: item.tax_rate,
      }),
    ),
  );
  return (
    <Card className="gap-0 py-4">
      <CardContent className="grid gap-2 px-5 text-sm">
        <Row label={t("sales.form.subtotal")} value={rupees(totals.subtotal)} />
        {totals.discount > 0n ? (
          <Row label={t("sales.detail.discount")} value={`− ${rupees(totals.discount)}`} />
        ) : null}
        <Row label={t("sales.form.gst")} value={rupees(totals.tax)} />
        <div className="mt-1 flex items-baseline justify-between border-t pt-3">
          <span className="font-medium">{t("sales.form.total")}</span>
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

/** "Paid at the counter": records a payment together with the new sale. */
function PaymentNowFields({
  control,
  register,
  errors,
}: {
  control: FormControl;
  register: UseFormRegister<SaleFormValues>;
  errors: FieldErrors<SaleFormValues>;
}) {
  const method = useWatch({ control, name: "payment_method" });
  const { t } = useT();
  return (
    <Card className="gap-0 py-4">
      <CardContent className="grid gap-3 px-5">
        <FormField id="sale-payment-method" label={t("sales.form.paymentReceived")}>
          <Controller
            control={control}
            name="payment_method"
            render={({ field }) => (
              <Select
                value={field.value || NOT_PAID}
                onValueChange={(v) => field.onChange(v === NOT_PAID ? "" : v)}
              >
                <SelectTrigger id="sale-payment-method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NOT_PAID}>{t("sales.form.notPaid")}</SelectItem>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t("sales.form.paidBy", { method: t(`methods.${m}`).toLowerCase() })}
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
              id="sale-payment-amount"
              label={t("sales.form.paymentAmount")}
              error={errors.payment_amount?.message}
              hint={t("sales.form.emptyFullTotal")}
            >
              <Input
                id="sale-payment-amount"
                inputMode="decimal"
                placeholder={t("sales.form.fullTotal")}
                className="tabular-nums"
                {...fieldAria(
                  "sale-payment-amount",
                  errors.payment_amount?.message,
                  t("sales.form.emptyFullTotal"),
                )}
                {...register("payment_amount")}
              />
            </FormField>
            <FormField id="sale-payment-reference" label={t("sales.form.reference")}>
              <Input
                id="sale-payment-reference"
                placeholder={t("common.optional")}
                {...register("payment_reference")}
              />
            </FormField>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
