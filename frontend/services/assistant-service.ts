import { api, v1 } from "@/services/api-client";
import type { ApiSuccess } from "@/types/api";
import type {
  AskResult,
  AssistantAction,
  AssistantStatus,
  Conversation,
  ConversationDetail,
} from "@/types/assistant";

// The model may look up several things before answering: allow more than the default timeout.
const ASK_TIMEOUT_MS = 180_000; // matches Nginx's limit for /api/v1/assistant/ask

/** AI business assistant (Phase 20). */
export const assistantService = {
  status: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<AssistantStatus>>(v1("/assistant/status"), { signal })).data,

  ask: async (question: string, conversationId?: string | null) =>
    (
      await api.post<ApiSuccess<AskResult>>(
        v1("/assistant/ask"),
        { question, conversation_id: conversationId ?? null },
        { timeoutMs: ASK_TIMEOUT_MS },
      )
    ).data,

  conversations: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<Conversation[]>>(v1("/assistant/conversations"), { signal })).data,

  conversation: async (id: string, signal?: AbortSignal) =>
    (
      await api.get<ApiSuccess<ConversationDetail>>(v1(`/assistant/conversations/${id}`), {
        signal,
      })
    ).data,

  deleteConversation: (id: string) => api.delete<void>(v1(`/assistant/conversations/${id}`)),

  confirm: async (actionId: string) =>
    (await api.post<ApiSuccess<AssistantAction>>(v1(`/assistant/actions/${actionId}/confirm`)))
      .data,

  cancel: async (actionId: string) =>
    (await api.post<ApiSuccess<AssistantAction>>(v1(`/assistant/actions/${actionId}/cancel`))).data,
};
