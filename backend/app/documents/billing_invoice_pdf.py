"""PaviqBiz's own invoice to a business for its plan (Phase 19).

With PaviqLabs' GSTIN configured it's a GST tax invoice (prices include GST, split into taxable
value and CGST+SGST or IGST); otherwise a payment receipt with no tax lines. Everything printed
comes from the snapshots taken when the payment was confirmed.
"""

import io
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table

from app.core.config import get_settings
from app.documents.base import RULE, SHADE, escape, lines, money, numbered_canvas, styles
from app.models.billing import BillingCycle, BillingPayment, BillingProvider
from app.utils.amount_words import amount_in_words
from app.utils.dates import format_date_short
from app.utils.gst import state_label, state_tax_name

PAGE_WIDTH = A4[0] - 28 * mm


def _day(value: Any) -> str:
    zone = ZoneInfo(get_settings().BUSINESS_TIMEZONE)
    return format_date_short(value.astimezone(zone).date()) if value else ""


def _party(s: dict[str, Any], heading: str, party: dict[str, Any]) -> list[Paragraph]:
    out = [
        Paragraph(heading, s["label"]),
        Paragraph(f"<b>{escape(party.get('name'))}</b>", s["base"]),
    ]
    if party.get("address"):
        out.append(Paragraph(lines(party["address"]), s["base"]))
    place = ", ".join(p for p in (party.get("city"), party.get("state")) if p)
    if place:
        out.append(Paragraph(escape(place), s["base"]))
    if party.get("gstin"):
        out.append(Paragraph(f"GSTIN: <b>{escape(party['gstin'])}</b>", s["base"]))
    if party.get("email"):
        out.append(Paragraph(escape(party["email"]), s["base"]))
    return out


def render_billing_invoice(payment: BillingPayment) -> bytes:
    s = styles()
    seller = payment.seller_snapshot or {}
    buyer = payment.buyer_snapshot or {}
    tax_invoice = payment.taxable_value is not None
    title = "TAX INVOICE" if tax_invoice else "PAYMENT RECEIPT"
    number = payment.invoice_number or "Complimentary"
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"{title.title()} {number}",
        author=seller.get("name") or "PaviqLabs",
        creator="PaviqBiz",
    )

    header = Table(
        [[
            [Paragraph(escape(seller.get("name") or "PaviqLabs"), s["business"]),
             *_party(s, "", seller)[2:]],  # address, GSTIN (skip the label and name)
            [Paragraph(title, s["title"]), Spacer(1, 2 * mm),
             Paragraph(f"No. <b>{escape(number)}</b>", s["right"]),
             Paragraph(f"Date: {_day(payment.paid_at)}", s["right"])],
        ]],
        colWidths=[PAGE_WIDTH - 80 * mm, 80 * mm],
        style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)],
    )  # fmt: skip

    place = state_label(buyer.get("state_code"))
    bill_to = _party(s, "BILLED TO", buyer)
    if tax_invoice and place:
        bill_to.append(Paragraph(f"Place of supply: {escape(place)}", s["base"]))
    parties = Table([[bill_to]], colWidths=[PAGE_WIDTH],
                    style=[("LEFTPADDING", (0, 0), (-1, -1), 0)])  # fmt: skip

    cycle = "1 year" if payment.cycle is BillingCycle.YEARLY else "1 month"
    period = f"{_day(payment.period_start)} to {_day(payment.period_end)}"
    description = [
        Paragraph(f"<b>PaviqBiz {escape(payment.plan_name)} plan</b> ({cycle})", s["base"]),
        Paragraph(f"Service period: {period}", s["small"]),
    ]
    if tax_invoice:
        description.append(Paragraph("SAC 998314 (software as a service)", s["small"]))

    def amt(text: str) -> Paragraph:
        return Paragraph(text, s["right"])

    rows: list[list[Any]] = [
        [Paragraph("DESCRIPTION", s["label"]), Paragraph("AMOUNT (₹)", s["label"])],
        [description, amt(money(payment.list_price))],
    ]
    if payment.credit > 0:
        rows.append(
            [
                Paragraph("Less: unused days of the previous plan", s["base"]),
                "-" + money(payment.credit),
            ]
        )
    if tax_invoice:
        taxable = payment.taxable_value or Decimal("0")
        rows.append([Paragraph("Taxable value", s["base"]), amt(money(taxable))])
        rate = get_settings().BILLING_GST_RATE
        if payment.igst:
            rows.append([Paragraph(f"IGST @ {rate}%", s["base"]), amt(money(payment.igst))])
        else:
            half = f"{Decimal(rate) / 2:g}"
            rows.append(
                [Paragraph(f"CGST @ {half}%", s["base"]), amt(money(payment.cgst or Decimal("0")))]
            )
            rows.append([
                Paragraph(f"{state_tax_name(buyer.get('state_code'))} @ {half}%", s["base"]),
                amt(money(payment.sgst or Decimal("0"))),
            ])  # fmt: skip
    rows.append(
        [
            Paragraph("<b>Total paid</b>", s["base"]),
            Paragraph(f"<b>{money(payment.amount, symbol=True)}</b>", s["right"]),
        ]
    )
    items = Table(rows, colWidths=[PAGE_WIDTH - 45 * mm, 45 * mm])
    items.setStyle([
        ("BACKGROUND", (0, 0), (-1, 0), SHADE),
        ("LINEBELOW", (0, 0), (-1, -1), 0.3, RULE),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ])  # fmt: skip

    reference = f" (ref. {payment.reference})" if payment.reference else ""
    how = {
        BillingProvider.RAZORPAY: "Paid online through Razorpay",
        BillingProvider.FAKE: "Test payment (development mode, no money moved)",
        BillingProvider.MANUAL: f"Recorded by PaviqBiz{reference}",
    }[payment.provider]
    if payment.provider_payment_id:
        how += f", payment ID {payment.provider_payment_id}"
    story: list[Any] = [
        header, Spacer(1, 6 * mm), parties, Spacer(1, 5 * mm), items, Spacer(1, 3 * mm),
        Paragraph(f"Amount in words: {escape(amount_in_words(payment.amount))}", s["small"]),
        Spacer(1, 2 * mm), Paragraph(escape(how) + ".", s["muted"]),
    ]  # fmt: skip
    if tax_invoice:
        story.append(
            Paragraph("Prices include GST. Tax is not payable on reverse charge.", s["muted"])
        )
    else:
        story.append(
            Paragraph("This is a receipt for your payment, not a GST tax invoice.", s["muted"])
        )
    support = get_settings().BILLING_SUPPORT_EMAIL
    if support:
        story.append(Paragraph(f"Questions about this bill: {escape(support)}", s["muted"]))
    doc.build(story, canvasmaker=numbered_canvas(f"PaviqBiz {title.title()} {number}", None))
    return buffer.getvalue()
