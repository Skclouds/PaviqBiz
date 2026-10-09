import type { ActivityEntry } from "@/types/auth";
import { FOLLOW_UP_KIND_LABEL } from "@/features/collections/constants";
import type { FollowUpKind } from "@/types/collection";
import { dateTimeFormat, formatDate, formatINR } from "@/utils/format";

const LABELS: Record<string, string> = {
  "organization.created": "created the business",
  "organization.updated": "changed business details",
  "member.added": "added a team member",
  "member.role_changed": "changed a team member's role",
  "member.removed": "removed a team member",
  "user.logged_in": "logged in",
  "user.logged_out": "logged out",
  "user.switched_organization": "switched to this business",
  "customer.created": "added the customer",
  "customer.updated": "updated",
  "customer.archived": "archived the customer",
  "customer.restored": "restored the customer",
  "product.created": "added the product",
  "product.updated": "updated the product",
  "product.archived": "archived the product",
  "product.restored": "restored the product",
  "sale.created": "recorded the sale",
  "sale.updated": "edited the sale",
  "sale.cancelled": "cancelled the sale",
  "payment.recorded": "recorded a payment",
  "payment.voided": "voided a payment",
  "expense.created": "added an expense",
  "expense.updated": "edited an expense",
  "expense.deleted": "deleted an expense",
  "expense_category.created": "added an expense category",
  "expense_category.renamed": "renamed an expense category",
  "expense_category.archived": "archived an expense category",
  "expense_category.restored": "restored an expense category",
  "task.created": "added a task",
  "task.updated": "updated a task",
  "task.completed": "completed a task",
  "task.reopened": "reopened a task",
  "task.deleted": "deleted a task",
  "inventory.adjusted": "adjusted stock",
  "supplier.created": "added the supplier",
  "supplier.updated": "updated the supplier",
  "supplier.archived": "archived the supplier",
  "supplier.restored": "restored the supplier",
  "purchase.created": "recorded the purchase bill",
  "purchase.updated": "edited the purchase bill",
  "purchase.cancelled": "cancelled the purchase bill",
  "purchase.payment_recorded": "recorded a payment to the supplier",
  "purchase.payment_voided": "voided a payment to the supplier",
  "promise.created": "recorded a promise to pay",
  "promise.cancelled": "withdrew a promise to pay",
  "collection.followup": "logged a follow-up",
  "message.queued": "sent a message",
  "customer.whatsapp_consent": "updated WhatsApp permission",
  "customer.email_preference": "updated email preference",
  "messaging.settings_updated": "changed messaging settings",
};

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
};

function fieldList(entry: ActivityEntry): string | null {
  const fields = entry.details?.fields;
  if (!Array.isArray(fields) || fields.length === 0) return null;
  return fields.map((f) => String(f).replaceAll("_", " ")).join(", ");
}

/** "Priya Sharma updated city, notes" */
export function describeActivity(entry: ActivityEntry): string {
  const actor = entry.actor_name ?? "Someone";
  const label = LABELS[entry.action] ?? entry.action;
  const fields = fieldList(entry);
  if (fields) return `${actor} ${label}: ${fields}`;
  const amount = entry.details?.amount;
  if (/^(payment|expense)\./.test(entry.action) && typeof amount === "string") {
    const method = typeof entry.details?.method === "string" ? ` by ${entry.details.method}` : "";
    return `${actor} ${label} of ${formatINR(Number(amount))}${method}`;
  }
  const { change, name, kind, promised_date } = entry.details ?? {};
  if (entry.action === "promise.created" && typeof amount === "string") {
    const by = typeof promised_date === "string" ? ` by ${formatDate(promised_date)}` : "";
    return `${actor} ${label} of ${formatINR(Number(amount))}${by}`;
  }
  if (entry.action === "collection.followup" && typeof kind === "string") {
    return `${actor} ${label} (${FOLLOW_UP_KIND_LABEL[kind as FollowUpKind] ?? kind})`;
  }
  if (entry.action === "inventory.adjusted" && typeof change === "string") {
    return `${actor} ${label} of ${typeof name === "string" ? name : "a product"} (${change.startsWith("-") ? change : `+${change}`})`;
  }
  return `${actor} ${label}`;
}

export function formatActivityTime(iso: string): string {
  return dateTimeFormat(TIME_OPTIONS).format(new Date(iso));
}
