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
import { PAYMENT_METHODS, type ApiSuccess, type PaymentMethod, type Sale } from "@/lib/types";
import { colors, font } from "@/theme";

/** Money received later against a sale. The server checks it doesn't exceed what's due. */
export default function RecordPayment() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const sale = useQuery({
    queryKey: orgKey("sale", id),
    queryFn: ({ signal }) => api.get<ApiSuccess<Sale>>(`/sales/${id}`, { signal }),
    select: (r) => r.data,
  });
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (value: string) =>
      api.post<ApiSuccess<Sale>>(`/sales/${id}/payments`, {
        amount: value,
        method,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orgKey() });
      router.back();
    },
    onError: (e) => {
      if (e instanceof NetworkError) setError(t("pay.unknownSaved"));
      else if (e instanceof ApiError && Array.isArray(e.details) && e.details.length > 0) {
        setError((e.details as { message?: string }[]).map((d) => d.message).join("\n"));
      } else setError(errorMessage(e, t));
    },
  });

  if (sale.isPending) return <LoadingState label={t("common.loading")} />;
  if (sale.isError) {
    return <ErrorState message={errorMessage(sale.error, t)} retryLabel={t("common.retry")} onRetry={() => void sale.refetch()} />;
  }
  const value = amount ?? sale.data.balance_due; // starts with the full balance, as sent by the server

  const submit = () => {
    const clean = cleanNumber(value, 2);
    setError(null);
    if (!clean) {
      setFieldError(t("sale.errAmount"));
      return;
    }
    setFieldError(null);
    save.mutate(clean);
  };

  return (
    <Screen>
      <Heading>{t("sale.title", { number: sale.data.display_number })}</Heading>
      <Muted>{t("pay.balance", { amount: formatINR(sale.data.balance_due) })}</Muted>
      <TextField label={t("pay.amount")} value={value} onChangeText={setAmount} keyboardType="decimal-pad" />
      <FieldError message={fieldError} />
      <Text style={styles.label}>{t("sale.method")}</Text>
      <Segmented
        label={t("sale.method")}
        value={method}
        onChange={setMethod}
        options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}` as MessageKey) }))}
      />
      {method !== "CASH" ? <TextField label={t("sale.reference")} value={reference} onChangeText={setReference} /> : null}
      {error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Button title={save.isPending ? t("pay.saving") : t("pay.save")} disabled={save.isPending} onPress={submit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
  error: { color: colors.danger, fontSize: font.sm },
});
