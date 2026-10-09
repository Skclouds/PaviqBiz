/**
 * Display helpers for phone numbers stored by the API in normalized form ("+919876543210").
 */

/** "+919876543210" → "+91 98765 43210"; other formats are returned unchanged. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const indian = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return indian ? `+91 ${indian[1]} ${indian[2]}` : phone;
}

export function telHref(phone: string): string {
  return `tel:${phone}`;
}

/** WhatsApp click-to-chat link (needs the full international number, digits only). */
export function whatsappHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  return phone.startsWith("+") && digits.length >= 10 ? `https://wa.me/${digits}` : null;
}
