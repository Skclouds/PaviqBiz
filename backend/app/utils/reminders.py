"""Payment reminder messages (Phase 15).

PaviqBiz prepares the text; the person reviews it and sends it themselves (WhatsApp, SMS…).
Plain, polite English with exact amounts. Kept free of database code so it's easy to test.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.documents.base import indian_grouping
from app.utils.dates import format_date_short

MAX_INVOICE_LINES = 8


def inr(value: Decimal) -> str:
    """Decimal("125000.5") → "₹1,25,000.50"; whole rupees drop the paise ("₹4,500")."""
    whole, _, fraction = f"{abs(value):.2f}".partition(".")
    sign = "-" if value < 0 else ""
    return f"{sign}₹{indian_grouping(whole)}" + ("" if fraction == "00" else f".{fraction}")


@dataclass(frozen=True)
class InvoiceDue:
    invoice_number: str
    sale_date: date
    due_date: date | None
    balance: Decimal
    days_overdue: int | None


@dataclass(frozen=True)
class PendingPromise:
    amount: Decimal
    promised_date: date


def whatsapp_number(phone: str | None) -> str | None:
    """Digits for wa.me links: only for full international numbers ("+919876543210")."""
    if not phone or not phone.startswith("+"):
        return None
    digits = "".join(ch for ch in phone if ch.isdigit())
    return digits if len(digits) >= 10 else None


def build_reminder(
    *,
    tone: str,
    customer_name: str,
    business_name: str,
    invoices: list[InvoiceDue],
    payment_details: str | None,
    promise: PendingPromise | None,
) -> str:
    outstanding = sum((i.balance for i in invoices), Decimal("0"))
    overdue = [i for i in invoices if i.days_overdue]
    overdue_total = sum((i.balance for i in overdue), Decimal("0"))

    if tone == "firm":
        oldest = max((i.days_overdue or 0) for i in overdue) if overdue else 0
        opening = (
            f"Dear {customer_name},\n\n"
            + (
                f"{inr(overdue_total)} on your account with {business_name} is overdue"
                f" (the oldest invoice by {oldest} day{'s' if oldest != 1 else ''})."
                if overdue
                else f"{inr(outstanding)} is pending on your account with {business_name}."
            )
            + " Please clear it at the earliest."
        )
    else:
        opening = (
            f"Namaste {customer_name},\n\n"
            f"This is a friendly reminder from {business_name}: {inr(outstanding)} is pending"
            " on your account"
            + (f", of which {inr(overdue_total)} is past its due date." if overdue else ".")
        )

    lines = [opening, "", "Pending invoices:"]
    for invoice in invoices[:MAX_INVOICE_LINES]:
        due = (
            f", due {format_date_short(invoice.due_date)}"
            + (f" ({invoice.days_overdue} days late)" if invoice.days_overdue else "")
            if invoice.due_date
            else ""
        )
        lines.append(
            f"• {invoice.invoice_number} of {format_date_short(invoice.sale_date)}: "
            f"{inr(invoice.balance)}{due}"
        )
    if len(invoices) > MAX_INVOICE_LINES:
        rest = invoices[MAX_INVOICE_LINES:]
        lines.append(
            f"• and {len(rest)} more ({inr(sum((i.balance for i in rest), Decimal('0')))})"
        )
    lines.append(f"Total: {inr(outstanding)}")

    if promise:
        lines += [
            "",
            f"As discussed, we look forward to {inr(promise.amount)} by "
            f"{format_date_short(promise.promised_date)}.",
        ]
    if payment_details:
        lines += ["", "You can pay to:", payment_details.strip()]
    lines += [
        "",
        "If you have already paid, please ignore this message and share the payment reference."
        if tone == "friendly"
        else "If you have already paid, please share the payment reference so we can update"
        " our records.",
        "",
        f"Thank you,\n{business_name}",
    ]
    return "\n".join(lines)
