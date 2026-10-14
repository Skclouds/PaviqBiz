import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { AmountRow, FieldError, ListItem, PickerSheet, Segmented, SectionTitle } from "@/components/kit";
import { Button, Card, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { ApiError, NetworkError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatINR } from "@/lib/format";
import type { MessageKey, TFunction } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import {
  emptyPurchaseDraft,
  purchaseLine,
  toPurchaseIn,
  validatePurchase,
  type PurchaseDraft,
  type PurchaseDraftError,
  type PurchaseDraftLine,
} from "@/lib/purchase-draft";
import type { PaymentChoice } from "@/lib/sale-draft";
import {
  PAYMENT_METHODS,
  type ApiSuccess,
  type Paginated,
  type Product,
  type Purchase,
  type PurchasePreview,
  type Supplier,
} from "@/lib/types";
import { useDebounced } from "@/lib/use-debounced";
import { colors, font, space } from "@/theme";

/** A supplier's bill. Like a sale: the server calculates GST and totals (preview first, then
 * save), and saving brings the stock in and updates costs. */
export default function NewPurchase() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PurchaseDraft>(emptyPurchaseDraft);
  const [errors, setErrors] = useState<PurchaseDraftError[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [picker, setPicker] = useState<"supplier" | "product" | null>(null);
  const [preview, setPreview] = useState<{ payload: string; data: PurchasePreview } | null>(null);

  const payload = useMemo(() => JSON.stringify(toPurchaseIn(draft, { withPayment: false })), [draft]);
  const current = preview?.payload === payload;
  const update = (patch: Partial<PurchaseDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const updateLine = (key: string, patch: Partial<PurchaseDraftLine>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const err = (field: string, line?: string) => {
    const e = errors.find((x) => x.field === field && x.line === line);
    return e ? t(e.key as MessageKey) : null;
  };

  const check = useMutation({
    mutationFn: () => api.post<ApiSuccess<PurchasePreview>>("/purchases/preview", toPurchaseIn(draft, { withPayment: false })),
    onSuccess: (r) => setPreview({ payload, data: r.data }),
    onError: (e) => setServerError(describe(e, t)),
  });
  const save = useMutation({
    mutationFn: () => api.post<ApiSuccess<Purchase>>("/purchases", toPurchaseIn(draft, { withPayment: true })),
    onSuccess: async (r) => {
      await queryClient.invalidateQueries({ queryKey: orgKey() });
      router.replace(`/purchases/${r.data.id}`);
    },
    onError: (e) => setServerError(e instanceof NetworkError ? t("purchase.unknownSaved") : describe(e, t)),
  });
  const run = (action: "check" | "save") => {
    const found = validatePurchase(draft);
    setErrors(found);
    setServerError(null);
    if (found.length) return;
    if (action === "check") check.mutate();
    else save.mutate();
  };

  return (
    <Screen>
      <SectionTitle>{t("purchase.supplier")}</SectionTitle>
      <ListItem
        title={draft.supplier?.name ?? t("purchase.chooseSupplier")}
        onPress={() => setPicker("supplier")}
        label={`${t("purchase.supplier")}: ${draft.supplier?.name ?? t("purchase.chooseSupplier")}`}
      />
      <FieldError message={err("supplier")} />
      <TextField label={t("purchase.billNumber")} value={draft.billNumber} onChangeText={(billNumber) => update({ billNumber })} />

      <SectionTitle>{t("sale.items")}</SectionTitle>
      {draft.lines.map((line) => (
        <Card key={line.key}>
          {line.product ? (
            <Text style={styles.lineTitle}>{line.product.name}</Text>
          ) : (
            <TextField label={t("sale.description")} value={line.description} onChangeText={(description) => updateLine(line.key, { description })} />
          )}
          <FieldError message={err("description", line.key)} />
          <View style={styles.row}>
            <View style={styles.flex}>
              <TextField label={t("sale.quantity")} value={line.quantity} onChangeText={(quantity) => updateLine(line.key, { quantity })} keyboardType="decimal-pad" />
              <FieldError message={err("quantity", line.key)} />
            </View>
            <View style={styles.flex}>
              <TextField label={t("purchase.unitCost")} value={line.unitCost} onChangeText={(unitCost) => updateLine(line.key, { unitCost })} keyboardType="decimal-pad" />
              <FieldError message={err("unitCost", line.key)} />
            </View>
          </View>
          <TextField
            label={t("sale.gst")}
            value={line.taxRate}
            onChangeText={(taxRate) => updateLine(line.key, { taxRate })}
            placeholder={line.product ? t("purchase.gstHint", { rate: line.product.tax_rate }) : "0"}
            keyboardType="decimal-pad"
          />
          <FieldError message={err("taxRate", line.key)} />
          <Button title={t("common.remove")} variant="outline" onPress={() => update({ lines: draft.lines.filter((l) => l.key !== line.key) })} />
        </Card>
      ))}
      <FieldError message={err("items")} />
      <View style={styles.row}>
        <View style={styles.flex}>
          <Button title={t("sale.addProduct")} variant="outline" onPress={() => setPicker("product")} />
        </View>
        <View style={styles.flex}>
          <Button title={t("sale.addCustom")} variant="outline" onPress={() => update({ lines: [...draft.lines, purchaseLine(null)] })} />
        </View>
      </View>

      <SectionTitle>{t("purchase.payment")}</SectionTitle>
      <Segmented<PaymentChoice>
        label={t("purchase.payment")}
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
          <TextField label={t("sale.amount")} value={draft.paymentAmount} onChangeText={(paymentAmount) => update({ paymentAmount })} keyboardType="decimal-pad" />
          <FieldError message={err("paymentAmount")} />
        </>
      ) : null}
      {draft.payment !== "none" ? (
        <>
          <Segmented
            label={t("sale.method")}
            value={draft.method}
            onChange={(method) => update({ method })}
            options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}` as MessageKey) }))}
          />
          <TextField label={t("sale.reference")} value={draft.reference} onChangeText={(reference) => update({ reference })} />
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
          <AmountRow label={t("sale.subtotal")} value={formatINR(preview.data.subtotal)} />
          {preview.data.supply_type === "INTER" ? (
            <AmountRow label={t("sale.igst")} value={formatINR(preview.data.igst_total)} />
          ) : (
            <>
              <AmountRow label={t("sale.cgst")} value={formatINR(preview.data.cgst_total)} />
              <AmountRow label="SGST" value={formatINR(preview.data.sgst_total)} />
            </>
          )}
          <AmountRow label={t("sale.total")} value={formatINR(preview.data.total)} strong />
          <Muted>{current ? t("purchase.previewNote") : t("sale.changed")}</Muted>
        </Card>
      ) : null}

      {serverError ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {serverError}
        </Text>
      ) : null}
      <Button
        title={check.isPending ? t("sale.reviewing") : t("sale.review")}
        variant={current ? "outline" : "primary"}
        disabled={check.isPending || save.isPending}
        onPress={() => run("check")}
      />
      {current ? (
        <Button
          title={save.isPending ? t("sale.saving") : `${t("purchase.save")} · ${formatINR(preview?.data.total)}`}
          disabled={save.isPending}
          onPress={() => run("save")}
        />
      ) : null}

      <SupplierPicker
        visible={picker === "supplier"}
        onClose={() => setPicker(null)}
        onPick={(supplier) => {
          update({ supplier });
          setPicker(null);
        }}
      />
      <ProductPicker
        visible={picker === "product"}
        onClose={() => setPicker(null)}
        onPick={(product) => {
          update({ lines: [...draft.lines, purchaseLine(product)] });
          setPicker(null);
        }}
      />
    </Screen>
  );
}

function describe(error: unknown, t: TFunction): string {
  if (error instanceof ApiError && Array.isArray(error.details) && error.details.length > 0) {
    return (error.details as { message?: string }[]).map((d) => d.message).filter(Boolean).join("\n");
  }
  return errorMessage(error, t);
}

function SupplierPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (s: { id: string; name: string }) => void }) {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const query = useQuery({
    queryKey: orgKey("suppliers", "pick", q),
    queryFn: ({ signal }) => api.get<Paginated<Supplier>>("/suppliers", { query: { q, page_size: 30 }, signal }),
    enabled: visible,
  });
  return (
    <PickerSheet
      visible={visible}
      title={t("purchase.chooseSupplier")}
      search={search}
      onSearch={setSearch}
      searchPlaceholder={t("purchase.searchSuppliers")}
      items={query.data?.data ?? []}
      loading={query.isPending}
      emptyText={t("purchase.noSuppliers")}
      keyOf={(s) => s.id}
      onClose={onClose}
      closeLabel={t("common.cancel")}
      renderItem={(s) => (
        <ListItem title={s.name} subtitle={[s.gstin, s.city].filter(Boolean).join(" · ")} onPress={() => onPick({ id: s.id, name: s.name })} />
      )}
    />
  );
}

function ProductPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (p: Product) => void }) {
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
      renderItem={(p) => <ListItem title={p.name} subtitle={[p.sku, `${t("sale.gst")} ${p.tax_rate}`].filter(Boolean).join(" · ")} onPress={() => onPick(p)} />}
    />
  );
}

const styles = StyleSheet.create({
  lineTitle: { fontSize: font.md, fontWeight: "700", color: colors.navy },
  row: { flexDirection: "row", gap: space.md },
  flex: { flex: 1, gap: space.xs },
  error: { color: colors.danger, fontSize: font.sm },
});
