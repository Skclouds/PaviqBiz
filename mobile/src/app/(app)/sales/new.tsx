import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { AmountRow, FieldError, ListItem, PickerSheet, Segmented, SectionTitle } from "@/components/kit";
import { Button, Card, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { ApiError, NetworkError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatINR } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import {
  customLine,
  emptyDraft,
  productLine,
  toSaleIn,
  validateDraft,
  type Draft,
  type DraftError,
  type DraftLine,
  type PaymentChoice,
} from "@/lib/sale-draft";
import {
  PAYMENT_METHODS,
  type ApiSuccess,
  type Customer,
  type Paginated,
  type Product,
  type Sale,
  type SalePreview,
} from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { colors, font, space } from "@/theme";

/**
 * New sale. The phone only collects choices; "Check total" asks the server to work out every
 * line, the GST split and the total (POST /sales/preview, nothing saved). Saving sends the same
 * request to POST /sales, which recalculates and saves it, with any counter payment, in one go.
 */
export default function NewSale() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ customerId?: string; customerName?: string }>();
  const [draft, setDraft] = useState<Draft>(() => ({
    ...emptyDraft(),
    customer: params.customerId && params.customerName ? { id: params.customerId, name: params.customerName } : null,
  }));
  const [errors, setErrors] = useState<DraftError[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [picker, setPicker] = useState<"customer" | "product" | null>(null);
  const [preview, setPreview] = useState<{ payload: string; data: SalePreview } | null>(null);

  const payload = useMemo(() => JSON.stringify(toSaleIn(draft, { withPayment: false })), [draft]);
  const previewIsCurrent = preview?.payload === payload;
  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const updateLine = (key: string, patch: Partial<DraftLine>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const lineError = (key: string, field: string) => {
    const error = errors.find((e) => e.line === key && e.field === field);
    return error ? t(error.key as MessageKey) : null;
  };

  const check = useMutation({
    mutationFn: () => api.post<ApiSuccess<SalePreview>>("/sales/preview", toSaleIn(draft, { withPayment: false })),
    onSuccess: (result) => setPreview({ payload, data: result.data }),
    onError: (error) => setServerError(describe(error, t)),
  });

  const save = useMutation({
    mutationFn: () => api.post<ApiSuccess<Sale>>("/sales", toSaleIn(draft, { withPayment: true })),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: orgKey() });
      router.replace(`/sales/${result.data.id}`);
    },
    onError: (error) =>
      setServerError(error instanceof NetworkError ? t("sale.unknownSaved") : describe(error, t)),
  });

  const run = (action: "check" | "save") => {
    const found = validateDraft(draft);
    setErrors(found);
    setServerError(null);
    if (found.length > 0) return;
    if (action === "check") check.mutate();
    else save.mutate();
  };

  const total = preview?.data.total;

  return (
    <Screen>
      <SectionTitle>{t("sale.customer")}</SectionTitle>
      <ListItem
        title={draft.customer?.name ?? t("common.walkIn")}
        value={t("sale.chooseCustomer")}
        valueTone="muted"
        onPress={() => setPicker("customer")}
        label={`${t("sale.customer")}: ${draft.customer?.name ?? t("common.walkIn")}. ${t("sale.chooseCustomer")}`}
      />

      <SectionTitle>{t("sale.items")}</SectionTitle>
      {draft.lines.map((line) => (
        <Card key={line.key}>
          {line.product ? (
            <Text style={styles.lineTitle}>{line.product.name}</Text>
          ) : (
            <TextField
              label={t("sale.description")}
              value={line.description}
              onChangeText={(description) => updateLine(line.key, { description })}
            />
          )}
          <FieldError message={lineError(line.key, "description")} />
          <View style={styles.lineFields}>
            <View style={styles.flex}>
              <TextField
                label={t("sale.quantity")}
                value={line.quantity}
                onChangeText={(quantity) => updateLine(line.key, { quantity })}
                keyboardType="decimal-pad"
              />
              <FieldError message={lineError(line.key, "quantity")} />
            </View>
            <View style={styles.flex}>
              <TextField
                label={t("sale.price")}
                value={line.unitPrice}
                onChangeText={(unitPrice) => updateLine(line.key, { unitPrice })}
                placeholder={line.product ? t("sale.priceHint", { price: formatINR(line.product.price) }) : undefined}
                keyboardType="decimal-pad"
              />
              <FieldError message={lineError(line.key, "unitPrice")} />
            </View>
          </View>
          {line.product ? (
            <Muted>{`${t("sale.gst")}: ${line.product.tax_rate}`}</Muted>
          ) : (
            <>
              <TextField
                label={t("sale.gst")}
                value={line.taxRate}
                onChangeText={(taxRate) => updateLine(line.key, { taxRate })}
                placeholder="0"
                keyboardType="decimal-pad"
              />
              <FieldError message={lineError(line.key, "taxRate")} />
            </>
          )}
          <Button
            title={t("common.remove")}
            variant="outline"
            onPress={() => update({ lines: draft.lines.filter((l) => l.key !== line.key) })}
          />
        </Card>
      ))}
      <FieldError message={errors.some((e) => e.field === "items") ? t("sale.errNoItems") : null} />
      <View style={styles.row}>
        <View style={styles.flex}>
          <Button title={t("sale.addProduct")} variant="outline" onPress={() => setPicker("product")} />
        </View>
        <View style={styles.flex}>
          <Button title={t("sale.addCustom")} variant="outline" onPress={() => update({ lines: [...draft.lines, customLine()] })} />
        </View>
      </View>

      <SectionTitle>{t("sale.payment")}</SectionTitle>
      <Segmented<PaymentChoice>
        label={t("sale.payment")}
        value={draft.payment}
        onChange={(payment) => update({ payment })}
        options={[
          { value: "none", label: t("sale.payNone") },
          { value: "full", label: t("sale.payFull") },
          { value: "part", label: t("sale.payPart") },
        ]}
      />
      {draft.payment === "part" ? (
        <>
          <TextField
            label={t("sale.amount")}
            value={draft.paymentAmount}
            onChangeText={(paymentAmount) => update({ paymentAmount })}
            keyboardType="decimal-pad"
          />
          <FieldError message={errors.some((e) => e.field === "paymentAmount") ? t("sale.errAmount") : null} />
        </>
      ) : null}
      {draft.payment !== "none" ? (
        <>
          <Text style={styles.label}>{t("sale.method")}</Text>
          <Segmented
            label={t("sale.method")}
            value={draft.method}
            onChange={(method) => update({ method })}
            options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}` as MessageKey) }))}
          />
          {draft.method !== "CASH" ? (
            <TextField label={t("sale.reference")} value={draft.reference} onChangeText={(reference) => update({ reference })} />
          ) : null}
        </>
      ) : null}

      {preview ? (
        <Card label={t("sale.previewTitle")}>
          <Text accessibilityRole="header" style={styles.lineTitle}>
            {t("sale.previewTitle")}
          </Text>
          {preview.data.items.map((item, i) => (
            <AmountRow key={i} label={`${item.description} × ${item.quantity}`} value={formatINR(item.total)} />
          ))}
          <View style={styles.divider} />
          <AmountRow label={t("sale.subtotal")} value={formatINR(preview.data.subtotal)} />
          {preview.data.discount_total !== "0.00" ? (
            <AmountRow label={t("sale.discount")} value={formatINR(preview.data.discount_total)} />
          ) : null}
          {preview.data.supply_type === "INTER" ? (
            <AmountRow label={t("sale.igst")} value={formatINR(preview.data.igst_total)} />
          ) : (
            <>
              <AmountRow label={t("sale.cgst")} value={formatINR(preview.data.cgst_total)} />
              <AmountRow label={preview.data.state_tax_name} value={formatINR(preview.data.sgst_total)} />
            </>
          )}
          <AmountRow label={t("sale.total")} value={formatINR(total)} strong />
          {preview.data.place_of_supply_label ? (
            <Muted>{t("sale.placeOfSupply", { place: preview.data.place_of_supply_label })}</Muted>
          ) : null}
          <Muted>{previewIsCurrent ? t("sale.previewNote") : t("sale.changed")}</Muted>
        </Card>
      ) : null}

      {serverError ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {serverError}
        </Text>
      ) : null}
      <Button
        title={check.isPending ? t("sale.reviewing") : t("sale.review")}
        variant={previewIsCurrent ? "outline" : "primary"}
        disabled={check.isPending || save.isPending}
        onPress={() => run("check")}
      />
      {previewIsCurrent ? (
        <Button
          title={save.isPending ? t("sale.saving") : `${t("sale.save")} · ${formatINR(total)}`}
          disabled={save.isPending}
          onPress={() => run("save")}
        />
      ) : null}

      <CustomerPicker
        visible={picker === "customer"}
        onClose={() => setPicker(null)}
        onPick={(customer) => {
          update({ customer });
          setPicker(null);
        }}
      />
      <ProductPicker
        visible={picker === "product"}
        onClose={() => setPicker(null)}
        onPick={(product) => {
          update({ lines: [...draft.lines, productLine(product)] });
          setPicker(null);
        }}
      />
    </Screen>
  );
}

/** Server validation messages: field-level details first, then the general message. */
function describe(error: unknown, t: ReturnType<typeof useAuth>["t"]): string {
  if (error instanceof ApiError && Array.isArray(error.details) && error.details.length > 0) {
    return (error.details as { message?: string }[])
      .map((d) => d.message)
      .filter(Boolean)
      .join("\n");
  }
  return errorMessage(error, t);
}

function CustomerPicker({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (customer: { id: string; name: string } | null) => void;
}) {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const query = useQuery({
    queryKey: orgKey("customers", "pick", q),
    queryFn: ({ signal }) => api.get<Paginated<Customer>>("/customers", { query: { q, page_size: 30 }, signal }),
    enabled: visible,
  });
  return (
    <PickerSheet
      visible={visible}
      title={t("sale.chooseCustomer")}
      search={search}
      onSearch={setSearch}
      searchPlaceholder={t("sale.searchCustomers")}
      items={query.data?.data ?? []}
      loading={query.isPending}
      emptyText={t("sale.noCustomers")}
      keyOf={(c) => c.id}
      onClose={onClose}
      closeLabel={t("common.cancel")}
      header={<ListItem title={t("common.walkIn")} onPress={() => onPick(null)} />}
      renderItem={(c) => (
        <ListItem title={c.name} subtitle={[c.phone, c.city].filter(Boolean).join(" · ")} onPress={() => onPick({ id: c.id, name: c.name })} />
      )}
    />
  );
}

function ProductPicker({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (product: Product) => void;
}) {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const query = useQuery({
    queryKey: orgKey("products", "pick", q),
    queryFn: ({ signal }) => api.get<Paginated<Product>>("/products", { query: { q, page_size: 30 }, signal }),
    enabled: visible,
  });
  return (
    <PickerSheet
      visible={visible}
      title={t("sale.addProduct")}
      search={search}
      onSearch={setSearch}
      searchPlaceholder={t("sale.searchProducts")}
      items={query.data?.data ?? []}
      loading={query.isPending}
      emptyText={t("sale.noProducts")}
      keyOf={(p) => p.id}
      onClose={onClose}
      closeLabel={t("common.cancel")}
      renderItem={(p) => (
        <ListItem
          title={p.name}
          subtitle={[p.sku, `${t("sale.gst")} ${p.tax_rate}`, p.track_stock && p.is_out_of_stock ? t("sale.outOfStock") : null]
            .filter(Boolean)
            .join(" · ")}
          value={formatINR(p.price)}
          onPress={() => onPick(p)}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  lineTitle: { fontSize: font.md, fontWeight: "700", color: colors.navy },
  lineFields: { flexDirection: "row", gap: space.md },
  flex: { flex: 1, gap: space.xs },
  row: { flexDirection: "row", gap: space.md },
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: space.xs },
  error: { color: colors.danger, fontSize: font.sm },
});
