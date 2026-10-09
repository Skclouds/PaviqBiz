import type { MessageChannel, MessageKind, MessageStatus } from "@/types/messaging";

export const CHANNEL_LABEL: Record<MessageChannel, string> = {
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
};

export const KIND_LABEL: Record<MessageKind, string> = {
  INVOICE: "Invoice",
  RECEIPT: "Receipt",
  STATEMENT: "Statement",
  REMINDER: "Payment reminder",
};

export const STATUS_LABEL: Record<MessageStatus, string> = {
  QUEUED: "Sending…",
  SENT: "Sent",
  DELIVERED: "Delivered",
  READ: "Read",
  FAILED: "Failed",
};

export const STATUS_STYLE: Record<MessageStatus, string> = {
  QUEUED: "bg-muted text-muted-foreground",
  SENT: "bg-brand-tint text-brand-blue",
  DELIVERED: "bg-success/10 text-success",
  READ: "bg-success/15 text-success",
  FAILED: "bg-destructive/10 text-destructive",
};
