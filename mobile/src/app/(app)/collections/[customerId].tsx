import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, Share, StyleSheet, Text, View } from "react-native";

import { AmountRow, Badge, DateChoice, FieldError, Segmented, SectionTitle } from "@/components/kit";
import { PdfActions } from "@/components/pdf-actions";
import { Button, Card, ErrorState, Heading, LoadingState, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate, formatINR } from "@/lib/format";
import type { MessageKey, TFunction } from "@/lib/i18n";
import { useCan, useOrgKey } from "@/lib/permissions";
import { cleanNumber } from "@/lib/sale-draft";
import {
  FOLLOWUP_KINDS,
  type ApiSuccess,
  type Customer,
  type CustomerCollections,
  type FollowUpKind,
  type PromiseInfo,
  type Reminder,
} from "@/lib/types";
import { colors, font, space } from "@/theme";

/** One customer's dues: what they owe, their promise, follow-ups, a reminder and a statement.
 * Promise outcomes (kept/broken) are worked out by the server from real payments. */
export default function CustomerCollectionsScreen() {
  const { customerId } = useLocalSearchParams<{ customerId: string }>();
  const { t } = useAuth();
  const can = useCan();
  const orgKey = useOrgKey();
  const customer = useQuery({
    queryKey: orgKey("customer", customerId),
    queryFn: ({ signal }) => api.get<ApiSuccess<Customer>>(`/customers/${customerId}`, { signal }),
    select: (r) => r.data,
  });
  const overview = useQuery({
    queryKey: orgKey("customer-collections", customerId),
    queryFn: ({ signal }) => api.get<ApiSuccess<CustomerCollections>>(`/customers/${customerId}/collections`, { signal }),
    select: (r) => r.data,
  });

  if (customer.isPending || overview.isPending) return <LoadingState label={t("common.loading")} />;
  const failed = customer.error ?? overview.error;
  if (failed || !customer.data || !overview.data) {
    return (
      <ErrorState
        message={errorMessage(failed, t)}
        retryLabel={t("common.retry")}
        onRetry={() => {
          void customer.refetch();
          void overview.refetch();
        }}
      />
    );
  }
  const c = customer.data;
  const o = overview.data;
  const canManage = can("collections:manage");

  return (
    <Screen
      onRefresh={
        <RefreshControl
          refreshing={overview.isRefetching}
          onRefresh={() => {
            void overview.refetch();
          }}
        />
      }
    >
      <View style={styles.head}>
        <Heading>{c.name}</Heading>
        <Muted>
          {o.last_payment_date
            ? t("coll.lastPayment", { date: formatBusinessDate(o.last_payment_date) })
            : t("coll.noPayment")}
        </Muted>
      </View>
      <Card>
        <AmountRow label={t("coll.outstanding")} value={formatINR(o.outstanding)} strong />
        <AmountRow label={t("coll.overdue")} value={formatINR(o.overdue)} />
        <Muted>
          {[t("coll.open", { count: o.open_invoices }), o.days_late ? t("coll.daysLate", { days: o.days_late }) : null]
            .filter(Boolean)
            .join(" · ")}
        </Muted>
        {o.promise ? <PromiseLine promise={o.promise} t={t} /> : null}
      </Card>

      {canManage ? <ReminderCard customerId={c.id} /> : null}
      <PdfActions
        path={`/customers/${c.id}/statement.pdf`}
        filename={`Statement-${c.name}.pdf`}
        openLabel={t("coll.openStatement")}
        shareLabel={t("coll.shareStatement")}
      />
      {canManage ? <PromiseForm customerId={c.id} /> : null}
      {canManage ? <FollowUpForm customerId={c.id} /> : null}

      {o.promises.length > 0 ? (
        <>
          <SectionTitle>{t("coll.promises")}</SectionTitle>
          {o.promises.map((p) => (
            <Card key={p.id}>
              <PromiseLine promise={p} t={t} />
              {p.note ? <Muted>{p.note}</Muted> : null}
            </Card>
          ))}
        </>
      ) : null}

      <SectionTitle>{t("coll.followups")}</SectionTitle>
      {o.followups.length === 0 ? <Muted>{t("coll.noFollowups")}</Muted> : null}
      {o.followups.map((f) => (
        <Card key={f.id}>
          <Text style={styles.strong}>{t(`kind.${f.kind}` as MessageKey)}</Text>
          {f.note ? <Text style={styles.body}>{f.note}</Text> : null}
          <Muted>
            {t("coll.byLine", { when: formatBusinessDate(f.created_at.slice(0, 10)), name: f.created_by_name ?? "" })}
          </Muted>
        </Card>
      ))}
    </Screen>
  );
}

function PromiseLine({ promise, t }: { promise: PromiseInfo; t: TFunction }) {
  const tone = promise.outcome === "KEPT" ? "success" : promise.outcome === "BROKEN" ? "danger" : promise.outcome === "PENDING" ? "warning" : "neutral";
  return (
    <View style={styles.promise}>
      <Badge text={t(`coll.outcome.${promise.outcome}` as MessageKey)} tone={tone} />
      <Text style={styles.body}>
        {t("coll.promiseOn", { amount: formatINR(promise.amount), date: formatBusinessDate(promise.promised_date) })}
      </Text>
    </View>
  );
}

/** A reminder the person reviews and sends themselves. PaviqBiz never sends it. */
function ReminderCard({ customerId }: { customerId: string }) {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const [tone, setTone] = useState<"friendly" | "firm">("friendly");
  const reminder = useQuery({
    queryKey: orgKey("reminder", customerId, tone),
    queryFn: ({ signal }) => api.get<ApiSuccess<Reminder>>(`/customers/${customerId}/reminder`, { query: { tone }, signal }),
    select: (r) => r.data,
  });
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.strong}>
        {t("coll.reminder")}
      </Text>
      <Segmented
        label={t("coll.reminder")}
        value={tone}
        onChange={setTone}
        options={[
          { value: "friendly", label: t("coll.friendly") },
          { value: "firm", label: t("coll.firm") },
        ]}
      />
      {reminder.data ? (
        <>
          <Text selectable style={styles.message}>
            {reminder.data.message}
          </Text>
          <Muted>{t("coll.reminderNote")}</Muted>
          {reminder.data.whatsapp_number ? (
            <Button
              title={t("coll.sendWhatsApp")}
              onPress={() =>
                void Linking.openURL(
                  `https://wa.me/${reminder.data.whatsapp_number}?text=${encodeURIComponent(reminder.data.message)}`,
                )
              }
            />
          ) : null}
          <Button
            title={t("coll.shareReminder")}
            variant="outline"
            onPress={() => void Share.share({ message: reminder.data.message })}
          />
        </>
      ) : reminder.isError ? (
        <Muted>{errorMessage(reminder.error, t)}</Muted>
      ) : (
        <Muted>{t("common.loading")}</Muted>
      )}
    </Card>
  );
}

function useSaved(customerId: string) {
  const queryClient = useQueryClient();
  const orgKey = useOrgKey();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: orgKey("customer-collections", customerId) });
    await queryClient.invalidateQueries({ queryKey: orgKey("collections") });
    await queryClient.invalidateQueries({ queryKey: orgKey("collections-summary") });
  };
}

function detailMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError && Array.isArray(error.details) && error.details.length > 0) {
    return (error.details as { message?: string }[]).map((d) => d.message).join("\n");
  }
  return errorMessage(error, t);
}

function PromiseForm({ customerId }: { customerId: string }) {
  const { t } = useAuth();
  const saved = useSaved(customerId);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: object) => api.post(`/customers/${customerId}/promises`, body),
    onSuccess: async () => {
      await saved();
      setOpen(false);
      setAmount("");
      setNote("");
      setDate(null);
    },
    onError: (e) => setError(detailMessage(e, t)),
  });
  if (!open) return <Button title={t("coll.addPromise")} variant="outline" onPress={() => setOpen(true)} />;
  const submit = () => {
    const clean = cleanNumber(amount, 2);
    if (!clean) return setError(t("sale.errAmount"));
    if (!date) return setError(t("coll.errDate"));
    setError(null);
    save.mutate({ amount: clean, promised_date: date, ...(note.trim() ? { note: note.trim() } : {}) });
  };
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.strong}>
        {t("coll.addPromise")}
      </Text>
      <TextField label={t("coll.promiseAmount")} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <DateChoice
        label={t("coll.promiseDate")}
        value={date}
        onChange={setDate}
        labels={{ today: t("when.today"), tomorrow: t("when.tomorrow"), week: t("when.week"), none: t("when.none"), pick: t("when.pick") }}
      />
      <TextField label={t("coll.promiseNote")} value={note} onChangeText={setNote} />
      <FieldError message={error} />
      <Button title={t("coll.savePromise")} disabled={save.isPending} onPress={submit} />
    </Card>
  );
}

function FollowUpForm({ customerId }: { customerId: string }) {
  const { t } = useAuth();
  const saved = useSaved(customerId);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FollowUpKind>("CALL");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.post(`/customers/${customerId}/followups`, { kind, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: async () => {
      await saved();
      setOpen(false);
      setNote("");
    },
    onError: (e) => setError(detailMessage(e, t)),
  });
  if (!open) return <Button title={t("coll.logFollowup")} variant="outline" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.strong}>
        {t("coll.logFollowup")}
      </Text>
      <Text style={styles.label}>{t("coll.followupKind")}</Text>
      <Segmented
        label={t("coll.followupKind")}
        value={kind}
        onChange={setKind}
        options={FOLLOWUP_KINDS.map((k) => ({ value: k, label: t(`kind.${k}` as MessageKey) }))}
      />
      <TextField label={t("coll.followupNote")} value={note} onChangeText={setNote} multiline />
      <FieldError message={error} />
      <Button title={t("coll.saveFollowup")} disabled={save.isPending} onPress={() => save.mutate()} />
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.xs },
  promise: { gap: space.xs, marginTop: space.xs },
  strong: { fontSize: font.md, fontWeight: "700", color: colors.navy },
  body: { fontSize: font.md, color: colors.text },
  label: { fontSize: font.sm, fontWeight: "600", color: colors.text },
  message: {
    fontSize: font.md,
    color: colors.text,
    backgroundColor: colors.tint,
    borderRadius: 8,
    padding: space.md,
  },
});
