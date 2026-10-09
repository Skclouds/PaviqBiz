import type { FollowUpKind, PromiseOutcome } from "@/types/collection";

export const FOLLOW_UP_KIND_LABEL: Record<FollowUpKind, string> = {
  WHATSAPP: "WhatsApp",
  CALL: "Call",
  SMS: "SMS",
  EMAIL: "Email",
  VISIT: "Visit",
  NOTE: "Note",
};

export const FOLLOW_UP_KINDS = Object.keys(FOLLOW_UP_KIND_LABEL) as FollowUpKind[];

export const OUTCOME_LABEL: Record<PromiseOutcome, string> = {
  PENDING: "Promised",
  KEPT: "Kept",
  BROKEN: "Missed",
  CANCELLED: "Withdrawn",
};

export const OUTCOME_STYLE: Record<PromiseOutcome, string> = {
  PENDING: "bg-brand-tint text-brand-blue",
  KEPT: "bg-success/10 text-success",
  BROKEN: "bg-destructive/10 text-destructive",
  CANCELLED: "bg-muted text-muted-foreground",
};

/** WhatsApp click-to-chat with the message filled in (the person presses send themselves). */
export function whatsappMessageHref(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
