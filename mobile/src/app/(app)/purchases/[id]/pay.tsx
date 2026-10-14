import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { FieldError, Segmented } from "@/components/kit";
import { Button, ErrorState, Heading, LoadingState, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { ApiError, NetworkError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatINR } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import { cleanNumber } from "@/lib/sale-draft";
import { PAYMENT_METHODS, type ApiSuccess, type PaymentMethod, type Purchase } from "@/lib/types";
import { colors, font } from "@/theme";

/** Money paid to the supplier against this bill. The server refuses more than is owed. */
export default function PaySupplier() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const bill = useQuery({
    queryKey: orgKey("purchase", id),
    queryFn: ({ signal }) => api.get<ApiSuccess<Purchase>>(`/purchases/${id}`, { signal }),
    select: (r) => r.data,
  });
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (value: string) =>
      api.post(`/purchases/${id}/payments`, { amount: value, method, ...(reference.trim() ? { reference: reference.trim() } : {}) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orgKey() });
      router.back();
    },
    onError: (e) => {
      if (e instanceof NetworkError) return setError(t("pay.unknownSaved"));
      if (e instanceof ApiError && Array.isArray(e.details) && e.details.length) {
        return setError((e.details as { message?: string }[]).map((d) => d.message).join("\n"));
      }
      setError(errorMessage(e, t)); // includes "not in your plan" from the server
    },
  });
  if (bill.isPending) return <LoadingState label={t("common.loading")} />;
  if (bill.isError) {
    return <ErrorState message={errorMessage(bill.error, t)} retryLabel={t("common.retry")} onRetry={() => void bill.refetch()} />;
  }
  const value = amount ?? bill.data.balance_due;
  const submit = () => {
    const clean = cleanNumber(value, 2);
    if (!clean) return setError(t("sale.errAmount"));
    setError(null);
    save.mutate(clean);
  };
  return (
    <Screen>
      <Heading>{`${bill.data.display_number} · ${bill.data.supplier.name}`}</Heading>
      <Muted>{t("pay.balance", { amount: formatINR(bill.data.balance_due) })}</Muted>
      <TextField label={t("pay.amount")} value={value} onChangeText={setAmount} keyboardType="decimal-pad" />
      <Text style={styles.label}>{t("sale.method")}</Text>
      <Segmented
        label={t("sale.method")}
        value={method}
        onChange={setMethod}
        options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}` as MessageKey) }))}
      />
      <TextField label={t("sale.reference")} value={reference} onChangeText={setReference} />
      <FieldError message={error} />
      <Button title={save.isPending ? t("pay.saving") : t("pay.save")} disabled={save.isPending} onPress={submit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
});
