import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, StyleSheet, Text } from "react-native";

import { Badge, FieldError, ListItem, Segmented, SectionTitle } from "@/components/kit";
import { Button, Card, ErrorState, Heading, LoadingState, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useCan, useOrgKey } from "@/lib/permissions";
import { cleanNumber } from "@/lib/sale-draft";
import type { ApiSuccess, Paginated, StockItem, StockMove } from "@/lib/types";
import { colors, font } from "@/theme";

type Mode = "add" | "remove" | "set";

/** One product's stock: count, alert level, history, and (with permission) a stock update.
 * The ledger is the server's; the app only sends what was counted or received. */
export default function StockDetail() {
  const { productId } = useLocalSearchParams<{ productId: string }>();
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const product = useQuery({
    queryKey: orgKey("product", productId),
    queryFn: ({ signal }) => api.get<ApiSuccess<StockItem>>(`/products/${productId}`, { signal }),
    select: (r) => r.data,
  });
  const history = useQuery({
    queryKey: orgKey("stock-history", productId),
    queryFn: ({ signal }) =>
      api.get<Paginated<StockMove>>(`/inventory/${productId}/transactions`, { query: { page_size: 30 }, signal }),
  });

  if (product.isPending) return <LoadingState label={t("common.loading")} />;
  if (product.isError) {
    return <ErrorState message={errorMessage(product.error, t)} retryLabel={t("common.retry")} onRetry={() => void product.refetch()} />;
  }
  const p = product.data;

  return (
    <Screen
      onRefresh={
        <RefreshControl
          refreshing={product.isRefetching}
          onRefresh={() => {
            void product.refetch();
            void history.refetch();
          }}
        />
      }
    >
      <Heading>{p.name}</Heading>
      <Card>
        <Text style={styles.qty}>{t("stock.onHand", { qty: p.stock_quantity, unit: p.unit })}</Text>
        {p.is_out_of_stock ? <Badge text={t("stock.out")} tone="danger" /> : p.is_low_stock ? <Badge text={t("stock.low")} tone="warning" /> : null}
        {p.reorder_level ? <Muted>{t("stock.reorder", { qty: p.reorder_level })}</Muted> : null}
      </Card>
      {can("inventory:receive") && p.track_stock ? <AdjustForm product={p} /> : null}

      <SectionTitle>{t("stock.history")}</SectionTitle>
      {history.data && history.data.data.length === 0 ? <Muted>{t("stock.noHistory")}</Muted> : null}
      {history.data?.data.map((m) => (
        <ListItem
          key={m.id}
          title={`${t(`move.${m.movement}` as MessageKey)} · ${m.quantity}`}
          subtitle={[formatBusinessDate(m.created_at.slice(0, 10)), m.reason, m.created_by_name].filter(Boolean).join(" · ")}
          value={t("stock.after", { qty: m.balance_after })}
          valueTone="muted"
        />
      ))}
    </Screen>
  );
}

function AdjustForm({ product }: { product: StockItem }) {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("add");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const save = useMutation({
    mutationFn: (qty: string) =>
      api.post<ApiSuccess<{ transaction: StockMove | null }>>(`/inventory/${product.id}/adjust`, {
        mode,
        quantity: qty,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      }),
    onSuccess: async (result) => {
      setQuantity("");
      setReason("");
      setMessage(result.data.transaction ? null : { text: t("stock.matches"), error: false });
      await queryClient.invalidateQueries({ queryKey: orgKey() });
    },
    onError: (e) =>
      setMessage({
        text:
          e instanceof ApiError && Array.isArray(e.details) && e.details.length
            ? (e.details as { message?: string }[]).map((d) => d.message).join("\n")
            : errorMessage(e, t),
        error: true,
      }),
  });
  const submit = () => {
    const clean = cleanNumber(quantity, 3);
    if (!clean) return setMessage({ text: t("sale.errQuantity"), error: true });
    setMessage(null);
    save.mutate(clean);
  };
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.title}>
        {t("stock.adjust")}
      </Text>
      <Segmented
        label={t("stock.adjust")}
        value={mode}
        onChange={setMode}
        options={[
          { value: "add", label: t("stock.mode.add") },
          { value: "remove", label: t("stock.mode.remove") },
          { value: "set", label: t("stock.mode.set") },
        ]}
      />
      <TextField label={t("stock.quantity")} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" />
      <TextField label={t("stock.reason")} value={reason} onChangeText={setReason} />
      {message?.error ? <FieldError message={message.text} /> : message ? <Muted>{message.text}</Muted> : null}
      <Button title={save.isPending ? t("stock.saving") : t("stock.save")} disabled={save.isPending} onPress={submit} />
    </Card>
  );
}

const styles = StyleSheet.create({
  qty: { fontSize: font.xl, fontWeight: "700", color: colors.navy },
  title: { fontSize: font.md, fontWeight: "700", color: colors.navy },
});
