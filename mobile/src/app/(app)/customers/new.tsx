import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { FieldError } from "@/components/kit";
import { Button, Screen, TextField, errorMessage } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useOrgKey } from "@/lib/permissions";
import type { ApiSuccess, Customer, CustomerInput } from "@/lib/types";
import { colors, font } from "@/theme";

type Field = keyof CustomerInput;
const FIELDS: { field: Field; key: "customer.name" | "customer.phone" | "customer.email" | "customer.gstin" | "customer.city" | "customer.state" }[] = [
  { field: "name", key: "customer.name" },
  { field: "phone", key: "customer.phone" },
  { field: "email", key: "customer.email" },
  { field: "gstin", key: "customer.gstin" },
  { field: "city", key: "customer.city" },
  { field: "state", key: "customer.state" },
];

/** Add a customer. The server validates phone (+91), email and GSTIN and rejects duplicates. */
export default function NewCustomer() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<Field, string>>({ name: "", phone: "", email: "", gstin: "", city: "", state: "" });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, string> = {};
      for (const { field } of FIELDS) if (values[field].trim()) body[field] = values[field].trim();
      return api.post<ApiSuccess<Customer>>("/customers", body);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: orgKey() });
      router.replace(`/customers/${result.data.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && Array.isArray(e.details)) {
        const byField: Partial<Record<Field, string>> = {};
        for (const d of e.details as { field?: string; message?: string }[]) {
          if (d.field && d.message) byField[d.field as Field] = d.message;
        }
        setFieldErrors(byField);
        setError(Object.keys(byField).length ? null : e.message);
      } else {
        setError(errorMessage(e, t));
      }
    },
  });

  const submit = () => {
    setError(null);
    if (!values.name.trim()) {
      setFieldErrors({ name: t("customer.errName") });
      return;
    }
    setFieldErrors({});
    save.mutate();
  };

  return (
    <Screen>
      {FIELDS.map(({ field, key }) => (
        <View key={field} style={styles.field}>
          <TextField
            label={field === "name" ? t(key) : `${t(key)} (${t("customer.optional")})`}
            value={values[field]}
            onChangeText={(text) => setValues((v) => ({ ...v, [field]: text }))}
            keyboardType={field === "phone" ? "phone-pad" : field === "email" ? "email-address" : "default"}
            autoCapitalize={field === "email" ? "none" : field === "gstin" ? "characters" : "words"}
            autoComplete={field === "phone" ? "tel" : field === "email" ? "email" : "off"}
          />
          <FieldError message={fieldErrors[field]} />
        </View>
      ))}
      {error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Button title={save.isPending ? t("customer.saving") : t("customer.save")} disabled={save.isPending} onPress={submit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.danger, fontSize: font.sm },
  field: { gap: 4 },
});
