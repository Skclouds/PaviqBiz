import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { FieldError, Segmented } from "@/components/kit";
import { Button, Screen, TextField, errorMessage } from "@/components/ui";
import { ApiError, NetworkError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { MessageKey } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import { cleanNumber } from "@/lib/sale-draft";
import { PAYMENT_METHODS, type ApiSuccess, type Expense, type ExpenseCategory, type PaymentMethod } from "@/lib/types";
import { colors, font } from "@/theme";

/** Record an expense. Its date is today (the server's business date) unless edited on the web. */
export default function NewExpense() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const categories = useQuery({
    queryKey: orgKey("expense-categories"),
    queryFn: ({ signal }) => api.get<ApiSuccess<ExpenseCategory[]>>("/expense-categories", { signal }),
    select: (r) => r.data.filter((c) => !c.is_archived),
  });
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [gst, setGst] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [payee, setPayee] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: object) => api.post<ApiSuccess<Expense>>("/expenses", body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orgKey() });
      router.back();
    },
    onError: (e) => {
      if (e instanceof NetworkError) return setError(t("exp.unknownSaved"));
      if (e instanceof ApiError && Array.isArray(e.details) && e.details.length) {
        return setError((e.details as { message?: string }[]).map((d) => d.message).join("\n"));
      }
      setError(errorMessage(e, t));
    },
  });

  const submit = () => {
    const found: Record<string, string> = {};
    const cleanAmount = cleanNumber(amount, 2);
    const cleanGst = gst ? cleanNumber(gst, 2) : "0";
    if (!categoryId) found.category = t("exp.errCategory");
    if (!cleanAmount) found.amount = t("sale.errAmount");
    if (!cleanGst) found.gst = t("exp.errGst");
    setErrors(found);
    setError(null);
    if (Object.keys(found).length) return;
    save.mutate({
      category_id: categoryId,
      amount: cleanAmount,
      gst_amount: cleanGst,
      payment_method: method,
      ...(payee.trim() ? { payee: payee.trim() } : {}),
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
  };

  return (
    <Screen>
      <Text style={styles.label}>{t("exp.category")}</Text>
      {categories.data ? (
        <Segmented
          label={t("exp.category")}
          value={categoryId ?? ""}
          onChange={setCategoryId}
          options={categories.data.map((c) => ({ value: c.id, label: c.name }))}
        />
      ) : categories.isError ? (
        <FieldError message={errorMessage(categories.error, t)} />
      ) : (
        <Text style={styles.muted}>{t("common.loading")}</Text>
      )}
      <FieldError message={errors.category} />
      <TextField label={t("exp.amount")} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <FieldError message={errors.amount} />
      <TextField label={t("exp.gst")} value={gst} onChangeText={setGst} keyboardType="decimal-pad" />
      <FieldError message={errors.gst} />
      <Text style={styles.label}>{t("exp.method")}</Text>
      <Segmented
        label={t("exp.method")}
        value={method}
        onChange={setMethod}
        options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}` as MessageKey) }))}
      />
      <TextField label={t("exp.payee")} value={payee} onChangeText={setPayee} />
      <TextField label={t("exp.reference")} value={reference} onChangeText={setReference} />
      <TextField label={t("exp.notes")} value={notes} onChangeText={setNotes} multiline />
      {error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Button title={save.isPending ? t("exp.saving") : t("exp.save")} disabled={save.isPending} onPress={submit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
  muted: { fontSize: font.sm, color: colors.muted },
  error: { color: colors.danger, fontSize: font.sm },
});
