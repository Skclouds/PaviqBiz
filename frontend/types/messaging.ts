/** Mirrors backend/app/schemas/messaging.py (Phase 17). */

export type MessageChannel = "WHATSAPP" | "EMAIL";
export type MessageKind = "INVOICE" | "RECEIPT" | "STATEMENT" | "REMINDER";
export type MessageStatus = "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED";

export interface MessagingSettings {
  provider_mode: "meta" | "fake" | "disabled";
  whatsapp_enabled: boolean;
  phone_number_id: string | null;
  waba_id: string | null;
  display_phone_number: string | null;
  verified_name: string | null;
  has_access_token: boolean;
  has_app_secret: boolean;
  webhook_url: string;
  verify_token: string;
  last_webhook_at: string | null;
  connection_checked_at: string | null;
  templates: Record<MessageKind, string>;
  template_language: string;
  template_bodies: Record<MessageKind, string>;
  template_has_document: Record<MessageKind, boolean>;
  cost_per_message: string | null;
  monthly_limit: number | null;
  email_enabled: boolean;
  email_reply_to: string | null;
}

export interface MessagingSettingsInput {
  whatsapp_enabled?: boolean;
  phone_number_id?: string;
  waba_id?: string;
  access_token?: string;
  app_secret?: string;
  templates?: Partial<Record<MessageKind, string>>;
  template_language?: string;
  cost_per_message?: string | null;
  monthly_limit?: number | null;
  email_enabled?: boolean;
}

export interface ConnectionCheck {
  ok: boolean;
  message: string;
  display_phone_number: string | null;
  verified_name: string | null;
}

export interface ChannelUsage {
  queued: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
}

export interface MessagingUsage {
  month: string;
  whatsapp: ChannelUsage;
  whatsapp_billable: number;
  whatsapp_estimated_cost: string;
  email: ChannelUsage;
  monthly_limit: number | null;
  whatsapp_counted: number;
  remaining: number | null;
}

export interface CustomerMessage {
  id: string;
  customer: { id: string; name: string };
  channel: MessageChannel;
  kind: MessageKind;
  status: MessageStatus;
  to_address: string;
  subject: string | null;
  preview: string | null;
  template_name: string | null;
  sale_id: string | null;
  payment_id: string | null;
  params: Record<string, unknown>;
  error_code: string | null;
  error_message: string | null;
  attempts: number;
  cost_estimate: string | null;
  billable: boolean | null;
  pricing_category: string | null;
  created_by_name: string | null;
  created_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
}

export interface MessageListParams {
  customer_id?: string;
  sale_id?: string;
  channel?: MessageChannel;
  status?: MessageStatus;
  kind?: MessageKind;
  page?: number;
  page_size?: number;
}

export interface MessageTarget {
  customer_id: string;
  kind: MessageKind;
  sale_id?: string;
  payment_id?: string;
  date_from?: string;
  date_to?: string;
}

export interface ChannelOption {
  channel: MessageChannel;
  available: boolean;
  reason: string | null;
  to: string | null;
  template_name: string | null;
  estimated_cost: string | null;
}

export interface MessagePreview {
  options: ChannelOption[];
  subject: string;
  email_text: string;
  whatsapp_text: string;
  attachment: string | null;
  monthly_limit: number | null;
  whatsapp_counted: number;
}

export interface MessagingPreferences {
  customer_id: string;
  whatsapp_consent: boolean;
  whatsapp_consent_at: string | null;
  whatsapp_consent_by: string | null;
  whatsapp_consent_note: string | null;
  whatsapp_opted_out_at: string | null;
  email_opted_out_at: string | null;
}
