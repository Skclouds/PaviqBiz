import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";

import { Badge, ListItem, PickerSheet } from "@/components/kit";
import { Button, Card, ErrorState, Heading, LoadingState, Muted, Screen, TextField, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBusinessDate } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { useOrgKey } from "@/lib/permissions";
import type {
  ApiSuccess,
  AskResult,
  AssistantAction,
  AssistantMessage,
  AssistantStatus,
  Conversation,
  ConversationDetail,
} from "@/lib/types";
import { colors, font, radius, space } from "@/theme";

/** Same as the server's limit (backend AI_TOTAL_BUDGET_SECONDS is 100s; Nginx allows 180s). */
const ASK_TIMEOUT_MS = 180_000;

/**
 * The business assistant. It answers only through the server's permission-checked tools, shows
 * what each answer is based on, and changes nothing unless the person taps Confirm on a proposed
 * action (which the server then runs through its normal service). Off unless the server says
 * it's available (configured, in the plan and within the monthly limit).
 */
export default function Assistant() {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const status = useQuery({
    queryKey: orgKey("assistant-status"),
    queryFn: ({ signal }) => api.get<ApiSuccess<AssistantStatus>>("/assistant/status", { signal }),
    select: (r) => r.data,
  });

  const ask = useMutation({
    mutationFn: (text: string) =>
      api.post<ApiSuccess<AskResult>>(
        "/assistant/ask",
        { question: text, ...(conversationId ? { conversation_id: conversationId } : {}) },
        { timeoutMs: ASK_TIMEOUT_MS },
      ),
    onSuccess: (result) => {
      setConversationId(result.data.conversation.id);
      setMessages((m) => [...m, result.data.question, result.data.answer]);
      setQuestion("");
      void queryClient.invalidateQueries({ queryKey: orgKey("assistant-status") });
    },
    onError: (e) => {
      setError(errorMessage(e, t));
      void status.refetch();
    },
  });

  const decide = useMutation({
    mutationFn: ({ action, verb }: { action: AssistantAction; verb: "confirm" | "cancel" }) =>
      api.post<ApiSuccess<AssistantAction>>(`/assistant/actions/${action.id}/${verb}`),
    onSuccess: (result) => {
      const updated = result.data;
      setMessages((list) =>
        list.map((m) => ({ ...m, actions: m.actions.map((a) => (a.id === updated.id ? updated : a)) })),
      );
      void queryClient.invalidateQueries({ queryKey: orgKey("tasks") });
    },
    onError: (e) => setError(errorMessage(e, t)),
  });

  const openConversation = async (id: string) => {
    setHistoryOpen(false);
    setError(null);
    try {
      const detail = await api.get<ApiSuccess<ConversationDetail>>(`/assistant/conversations/${id}`);
      setConversationId(detail.data.id);
      setMessages(detail.data.messages);
    } catch (e) {
      setError(errorMessage(e, t));
    }
  };

  const startNew = () => {
    setConversationId(null);
    setMessages([]);
    setError(null);
  };

  if (status.isPending) return <LoadingState label={t("common.loading")} />;
  if (status.isError) {
    return <ErrorState message={errorMessage(status.error, t)} retryLabel={t("common.retry")} onRetry={() => void status.refetch()} />;
  }
  const s = status.data;

  const submit = () => {
    const text = question.trim();
    if (!text || ask.isPending) return;
    setError(null);
    ask.mutate(text);
  };

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <Heading>{t("ai.title")}</Heading>
        <Muted>{t("ai.intro")}</Muted>
        {s.questions_limit !== null ? (
          <Muted>{t("ai.usage", { used: s.questions_used, limit: s.questions_limit })}</Muted>
        ) : null}
        {!s.available ? (
          <Card>
            <Text style={styles.body}>{t(`ai.reason.${s.reason}` as MessageKey)}</Text>
          </Card>
        ) : (
          <>
            <View style={styles.row}>
              <View style={styles.flex}>
                <Button title={t("ai.newChat")} variant="outline" onPress={startNew} />
              </View>
              <View style={styles.flex}>
                <Button title={t("ai.history")} variant="outline" onPress={() => setHistoryOpen(true)} />
              </View>
            </View>
            {messages.length === 0 ? <Muted>{t("ai.examples")}</Muted> : null}
            {messages.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                busy={decide.isPending}
                onDecide={(action, verb) => decide.mutate({ action, verb })}
              />
            ))}
            {ask.isPending ? <Muted>{t("ai.thinking")}</Muted> : null}
            {error ? (
              <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
                {error}
              </Text>
            ) : null}
            <TextField
              label={t("ai.placeholder")}
              value={question}
              onChangeText={setQuestion}
              maxLength={1000}
              multiline
              returnKeyType="send"
              onSubmitEditing={submit}
            />
            <Button title={ask.isPending ? t("ai.thinking") : t("ai.ask")} disabled={ask.isPending || !question.trim()} onPress={submit} />
          </>
        )}
        <History visible={historyOpen} onClose={() => setHistoryOpen(false)} onOpen={(id) => void openConversation(id)} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

function MessageBubble({
  message,
  busy,
  onDecide,
}: {
  message: AssistantMessage;
  busy: boolean;
  onDecide: (action: AssistantAction, verb: "confirm" | "cancel") => void;
}) {
  const { t } = useAuth();
  const mine = message.role === "USER";
  return (
    <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
      <Text selectable style={styles.body}>
        {message.content}
      </Text>
      {message.sources.length > 0 ? (
        <Text style={styles.sources}>
          {`${t("ai.sources")}: ${message.sources.map((s) => (s.period ? `${s.label} (${s.period})` : s.label)).join(" · ")}`}
        </Text>
      ) : null}
      {message.actions.map((action) => (
        <Card key={action.id}>
          <Text style={styles.body}>{action.summary}</Text>
          {action.status === "PROPOSED" ? (
            <View style={styles.row}>
              <View style={styles.flex}>
                <Button title={t("ai.confirm")} disabled={busy} onPress={() => onDecide(action, "confirm")} />
              </View>
              <View style={styles.flex}>
                <Button title={t("ai.cancelAction")} variant="outline" disabled={busy} onPress={() => onDecide(action, "cancel")} />
              </View>
            </View>
          ) : (
            <Badge
              text={
                action.status === "FAILED"
                  ? t("ai.action.FAILED", { error: action.error ?? "" })
                  : t(`ai.action.${action.status}` as MessageKey)
              }
              tone={action.status === "CONFIRMED" ? "success" : action.status === "FAILED" ? "danger" : "neutral"}
            />
          )}
        </Card>
      ))}
    </View>
  );
}

function History({ visible, onClose, onOpen }: { visible: boolean; onClose: () => void; onOpen: (id: string) => void }) {
  const { t } = useAuth();
  const orgKey = useOrgKey();
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: orgKey("assistant-conversations"),
    queryFn: ({ signal }) => api.get<ApiSuccess<Conversation[]>>("/assistant/conversations", { signal }),
    select: (r) => r.data,
    enabled: visible,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/assistant/conversations/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: orgKey("assistant-conversations") }),
  });
  return (
    <PickerSheet
      visible={visible}
      title={t("ai.history")}
      search=""
      onSearch={() => undefined}
      searchPlaceholder={t("ai.history")}
      items={list.data ?? []}
      loading={list.isPending}
      emptyText={t("ai.noHistory")}
      keyOf={(c) => c.id}
      onClose={onClose}
      closeLabel={t("common.done")}
      renderItem={(c) => (
        <View style={styles.historyRow}>
          <View style={styles.flex}>
            <ListItem title={c.title} subtitle={formatBusinessDate(c.updated_at.slice(0, 10))} onPress={() => onOpen(c.id)} />
          </View>
          <Button title={t("ai.delete")} variant="outline" disabled={remove.isPending} onPress={() => remove.mutate(c.id)} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  row: { flexDirection: "row", gap: space.md },
  flex: { flex: 1 },
  bubble: { padding: space.md, borderRadius: radius.lg, gap: space.sm, maxWidth: "92%" },
  mine: { alignSelf: "flex-end", backgroundColor: colors.tint },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  body: { fontSize: font.md, color: colors.text },
  sources: { fontSize: font.sm, color: colors.muted },
  error: { color: colors.danger, fontSize: font.sm },
  historyRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
