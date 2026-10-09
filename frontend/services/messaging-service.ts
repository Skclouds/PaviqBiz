import { api, v1 } from "@/services/api-client";
import type { ApiSuccess, Paginated } from "@/types/api";
import type {
  ConnectionCheck,
  CustomerMessage,
  MessageChannel,
  MessageListParams,
  MessagePreview,
  MessageTarget,
  MessagingPreferences,
  MessagingSettings,
  MessagingSettingsInput,
  MessagingUsage,
} from "@/types/messaging";

export const messagingService = {
  settings: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<MessagingSettings>>(v1("/messaging/settings"), { signal })).data,

  updateSettings: async (input: MessagingSettingsInput) =>
    (await api.patch<ApiSuccess<MessagingSettings>>(v1("/messaging/settings"), input)).data,

  checkConnection: async () =>
    (await api.post<ApiSuccess<ConnectionCheck>>(v1("/messaging/settings/check"))).data,

  usage: async (signal?: AbortSignal) =>
    (await api.get<ApiSuccess<MessagingUsage>>(v1("/messaging/usage"), { signal })).data,

  list: (params: MessageListParams, signal?: AbortSignal) =>
    api.get<Paginated<CustomerMessage>>(v1("/messages"), { query: { ...params }, signal }),

  preview: async (target: MessageTarget) =>
    (await api.post<ApiSuccess<MessagePreview>>(v1("/messages/preview"), target)).data,

  send: async (target: MessageTarget & { channel: MessageChannel }) =>
    (await api.post<ApiSuccess<CustomerMessage>>(v1("/messages"), target)).data,

  retry: async (messageId: string) =>
    (await api.post<ApiSuccess<CustomerMessage>>(v1(`/messages/${messageId}/retry`))).data,

  preferences: async (customerId: string, signal?: AbortSignal) =>
    (
      await api.get<ApiSuccess<MessagingPreferences>>(v1(`/customers/${customerId}/messaging`), {
        signal,
      })
    ).data,

  updatePreferences: async (
    customerId: string,
    input: { whatsapp_consent?: boolean; whatsapp_consent_note?: string; email_opt_out?: boolean },
  ) =>
    (
      await api.patch<ApiSuccess<MessagingPreferences>>(
        v1(`/customers/${customerId}/messaging`),
        input,
      )
    ).data,
};
