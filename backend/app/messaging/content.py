"""What each customer message says (Phase 17), for WhatsApp templates and for email.

Built when the worker sends the message, from the saved records, so a document is always the
current version (an invoice edited before sending is sent as edited).

WhatsApp templates must be approved in the business's WhatsApp Manager *exactly* as below
(category Utility; variables in this order). docs/MESSAGING.md has the full set-up.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from html import escape

from sqlalchemy.orm import Session

from app.documents.invoice_pdf import build_invoice_pdf
from app.documents.receipt_pdf import build_receipt_pdf, receipt_number
from app.documents.statement_pdf import build_statement_pdf
from app.mail.backends import Attachment
from app.messaging.whatsapp import Document
from app.models.collection import PromiseOutcome, PromiseStatus
from app.models.customer import Customer
from app.models.messaging import CustomerMessage, MessageKind
from app.models.organization import Organization
from app.models.payment import Payment
from app.models.sale import Sale
from app.repositories.collection_repository import CollectionRepository
from app.services.collection_service import build_statement, open_invoices_for, promise_outcome
from app.utils.dates import format_date_short
from app.utils.money import business_today
from app.utils.periods import financial_year_start
from app.utils.reminders import InvoiceDue, PendingPromise, build_reminder, inr

DEFAULT_TEMPLATES: dict[MessageKind, str] = {
    MessageKind.INVOICE: "paviqbiz_invoice",
    MessageKind.RECEIPT: "paviqbiz_receipt",
    MessageKind.STATEMENT: "paviqbiz_statement",
    MessageKind.REMINDER: "paviqbiz_payment_reminder",
}

# The approved wording of each template ({{n}} = body_params[n-1]). Shown in Settings so the
# business can copy it into WhatsApp Manager.
TEMPLATE_BODIES: dict[MessageKind, str] = {
    MessageKind.INVOICE: (
        "Hello {{1}}, here is invoice {{2}} from {{3}} for {{4}}. {{5}} "
        "Thank you for your business."
    ),
    MessageKind.RECEIPT: (
        "Hello {{1}}, we have received {{2}} against invoice {{3}}. Thank you for your payment. "
        "From {{4}}."
    ),
    MessageKind.STATEMENT: (
        "Hello {{1}}, please find your statement of account from {{2}} for {{3}}. "
        "Balance due today: {{4}}. Please contact us if anything doesn't match."
    ),
    MessageKind.REMINDER: (
        "Hello {{1}}, this is a reminder from {{2}}: {{3}} is pending on your account. {{4}} "
        "Please ignore this message if you have already paid."
    ),
}
TEMPLATE_HAS_DOCUMENT = {
    MessageKind.INVOICE: True,
    MessageKind.RECEIPT: True,
    MessageKind.STATEMENT: True,
    MessageKind.REMINDER: False,
}


class ContentUnavailableError(Exception):
    """What the message was about no longer exists or no longer applies (e.g. nothing owed)."""


@dataclass(frozen=True)
class Content:
    params: list[str]  # WhatsApp template variables
    subject: str
    text: str  # email plain text (also the log preview)
    html: str
    document: Document | None

    @property
    def attachments(self) -> tuple[Attachment, ...]:
        return (Attachment(self.document.filename, self.document.content),) if self.document else ()


def _html(business: Organization, paragraphs: list[str]) -> str:
    body = "".join(
        '<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1f2937">'
        f"{escape(p).replace(chr(10), '<br>')}</p>"
        for p in paragraphs
    )
    contact = " · ".join(escape(v) for v in (business.phone, business.email) if v)
    return (
        '<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:'
        '-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="background:#f3f4f6;padding:24px 12px"><tr><td align="center">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px">'
        '<tr><td><p style="margin:0 0 20px;font-size:18px;font-weight:700;color:#0d1f4f">'
        f"{escape(business.name)}</p>{body}"
        '<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#9ca3af">'
        f"{contact + '<br>' if contact else ''}Sent by {escape(business.name)} using PaviqBiz. "
        "If you'd rather not receive these emails, reply to let us know.</p>"
        "</td></tr></table></td></tr></table></body></html>"
    )


def _text(business: Organization, paragraphs: list[str]) -> str:
    contact = " · ".join(v for v in (business.phone, business.email) if v)
    footer = f"{business.name}" + (f"\n{contact}" if contact else "")
    return "\n\n".join([*paragraphs, footer]) + "\n"


def _payment_details(business: Organization) -> list[str]:
    return [f"You can pay to:\n{business.bank_details.strip()}"] if business.bank_details else []


def build_content(db: Session, message: CustomerMessage, business: Organization) -> Content:
    customer = message.customer
    if message.kind is MessageKind.INVOICE:
        return _invoice(db, message, business, customer)
    if message.kind is MessageKind.RECEIPT:
        return _receipt(db, message, business, customer)
    if message.kind is MessageKind.STATEMENT:
        return _statement(db, message, business, customer)
    return _reminder(db, business, customer)


def _invoice(
    db: Session, message: CustomerMessage, business: Organization, customer: Customer
) -> Content:
    sale = db.get(Sale, message.sale_id) if message.sale_id else None
    if sale is None or sale.organization_id != business.id or sale.status != "COMPLETED":
        raise ContentUnavailableError("The sale was cancelled or removed")
    if sale.balance_due <= 0:
        status = "Paid in full."
    elif sale.due_date:
        status = f"Amount due: {inr(sale.balance_due)} by {format_date_short(sale.due_date)}."
    else:
        status = f"Amount due: {inr(sale.balance_due)}."
    paragraphs = [
        f"Hello {customer.name},",
        f"Please find attached {sale.invoice_title.lower()} {sale.invoice_number} dated "
        f"{format_date_short(sale.sale_date)} for {inr(sale.total)}. {status}",
        *(_payment_details(business) if sale.balance_due > 0 else []),
        "Thank you for your business.",
    ]
    return Content(
        params=[customer.name, sale.invoice_number, business.name, inr(sale.total), status],
        subject=f"{sale.invoice_title} {sale.invoice_number} from {business.name}",
        text=_text(business, paragraphs),
        html=_html(business, paragraphs),
        document=Document(
            f"Invoice-{sale.invoice_number}.pdf".replace("/", "-"),
            build_invoice_pdf(sale, business),
        ),
    )


def _receipt(
    db: Session, message: CustomerMessage, business: Organization, customer: Customer
) -> Content:
    payment = db.get(Payment, message.payment_id) if message.payment_id else None
    if payment is None or payment.organization_id != business.id or payment.voided_at:
        raise ContentUnavailableError("The payment was voided or removed")
    number = receipt_number(payment)
    invoice = payment.sale.invoice_number
    paragraphs = [
        f"Hello {customer.name},",
        f"Thank you! We have received {inr(payment.amount)} on "
        f"{format_date_short(payment.payment_date)} against invoice {invoice}. "
        f"Balance still due on it: {inr(payment.sale.balance_due)}.",
        f"Your receipt {number} is attached.",
    ]
    return Content(
        params=[customer.name, inr(payment.amount), invoice, business.name],
        subject=f"Payment receipt {number} from {business.name}",
        text=_text(business, paragraphs),
        html=_html(business, paragraphs),
        document=Document(f"Receipt-{number}.pdf".replace("/", "-"), build_receipt_pdf(payment)),
    )


def _statement(
    db: Session, message: CustomerMessage, business: Organization, customer: Customer
) -> Content:
    today = business_today()
    date_to = date.fromisoformat(message.params.get("date_to") or today.isoformat())
    date_from = date.fromisoformat(
        message.params.get("date_from") or financial_year_start(date_to).isoformat()
    )
    statement = build_statement(
        CollectionRepository(db, business.id), customer, date_from, date_to, today
    )
    period = f"{format_date_short(date_from)} to {format_date_short(date_to)}"
    paragraphs = [
        f"Hello {customer.name},",
        f"Please find attached your statement of account for {period}.",
        f"Balance due as of {format_date_short(today)}: {inr(statement.outstanding)}.",
        *(_payment_details(business) if statement.outstanding > 0 else []),
        "Please let us know if anything doesn't match your records.",
    ]
    return Content(
        params=[customer.name, business.name, period, inr(statement.outstanding)],
        subject=f"Statement of account from {business.name} ({period})",
        text=_text(business, paragraphs),
        html=_html(business, paragraphs),
        document=Document(
            f"Statement-{date_to.isoformat()}.pdf", build_statement_pdf(statement, business)
        ),
    )


def _reminder(db: Session, business: Organization, customer: Customer) -> Content:
    today = business_today()
    repo = CollectionRepository(db, business.id)
    invoices = open_invoices_for(repo, customer.id, today)
    if not invoices:
        raise ContentUnavailableError("Nothing is owed any more")
    outstanding = sum((i.balance for i in invoices), Decimal("0"))
    overdue = [i for i in invoices if i.days_overdue]
    pending = next(
        (
            p
            for p in repo.promises(customer.id)
            if p.status == PromiseStatus.ACTIVE
            and promise_outcome(p, repo.paid_towards(p), today) == PromiseOutcome.PENDING
        ),
        None,
    )
    text = build_reminder(
        tone="friendly",
        customer_name=customer.name,
        business_name=business.name,
        invoices=[
            InvoiceDue(i.invoice_number, i.sale_date, i.due_date, i.balance, i.days_overdue)
            for i in invoices
        ],
        payment_details=business.bank_details,
        promise=PendingPromise(pending.amount, pending.promised_date) if pending else None,
    )
    if overdue:
        oldest = min(i.due_date for i in overdue if i.due_date)
        detail = (
            f"{inr(sum((i.balance for i in overdue), Decimal('0')))} of it is overdue "
            f"(since {format_date_short(oldest)})."
        )
    else:
        upcoming = [i.due_date for i in invoices if i.due_date]
        detail = (
            f"It is due by {format_date_short(min(upcoming))}."
            if upcoming
            else "Please clear it at your convenience."
        )
    paragraphs = text.split("\n\n")
    return Content(
        params=[customer.name, business.name, inr(outstanding), detail],
        subject=f"Payment reminder from {business.name}: {inr(outstanding)} pending",
        text=text + "\n",
        html=_html(business, paragraphs),
        document=None,
    )
