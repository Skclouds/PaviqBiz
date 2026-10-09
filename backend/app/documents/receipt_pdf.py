"""The payment receipt PDF: proof that money was received against an invoice."""

import io
from decimal import Decimal

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.documents.base import RULE, SHADE, escape, lines, money, numbered_canvas, styles
from app.models.payment import Payment
from app.utils.amount_words import amount_in_words
from app.utils.dates import format_date_short

PAGE_WIDTH = A4[0] - 28 * mm
METHOD_LABEL = {
    "CASH": "Cash",
    "UPI": "UPI",
    "CARD": "Card",
    "BANK_TRANSFER": "Bank transfer",
    "CHEQUE": "Cheque",
    "OTHER": "Other",
}


def receipt_number(payment: Payment) -> str:
    """ "S-0007/2" = the 2nd payment recorded against invoice S-0007 (voided ones keep their
    number, so numbers never shift)."""
    ordered = sorted(payment.sale.payments, key=lambda p: (p.payment_date, p.created_at))
    return f"{payment.sale.invoice_number}/{ordered.index(payment) + 1}"


def build_receipt_pdf(payment: Payment) -> bytes:
    s = styles()
    sale = payment.sale
    seller = sale.seller
    buyer = sale.buyer
    ordered = sorted(sale.payments, key=lambda p: (p.payment_date, p.created_at))
    received_so_far = sum(
        (p.amount for p in ordered[: ordered.index(payment) + 1] if p.voided_at is None),
        Decimal("0"),
    )
    balance_after = max(sale.total - received_so_far, Decimal("0"))

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"Payment receipt {receipt_number(payment)}",
        author=seller.get("name") or "",
        creator="PaviqBiz",
    )
    seller_lines = [Paragraph(escape(seller.get("name")), s["business"])]
    if seller.get("address"):
        seller_lines.append(Paragraph(lines(seller["address"]), s["base"]))
    place = ", ".join(p for p in (seller.get("city"), seller.get("state")) if p)
    if place:
        seller_lines.append(Paragraph(escape(place), s["base"]))
    if seller.get("gstin"):
        seller_lines.append(Paragraph(f"GSTIN: <b>{escape(seller['gstin'])}</b>", s["base"]))

    meta = Table(
        [
            [
                Paragraph("Receipt no.", s["muted"]),
                Paragraph(receipt_number(payment), s["right_bold"]),
            ],
            [
                Paragraph("Date", s["muted"]),
                Paragraph(format_date_short(payment.payment_date), s["right_bold"]),
            ],
        ],  # fmt: skip
        colWidths=[24 * mm, 40 * mm],
    )
    header = Table(
        [[seller_lines, [Paragraph("PAYMENT RECEIPT", s["title"]), Spacer(1, 3 * mm), meta]]],
        colWidths=[PAGE_WIDTH - 66 * mm, 66 * mm],
        style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)],
    )

    received_from = escape((buyer or {}).get("name")) or "Walk-in customer"
    amount_box = Table(
        [
            [Paragraph("AMOUNT RECEIVED", s["label"])],
            [Paragraph(money(payment.amount, symbol=True), s["big"])],
            [Paragraph(amount_in_words(payment.amount), s["base"])],
        ],
        colWidths=[PAGE_WIDTH],
        style=[
            ("BACKGROUND", (0, 0), (-1, -1), SHADE),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (0, 0), 7),
            ("BOTTOMPADDING", (0, -1), (-1, -1), 8),
        ],
    )
    details = [
        ("Received from", received_from),
        ("Payment method", METHOD_LABEL.get(payment.method, payment.method)),
    ]
    if payment.reference:
        details.append(("Reference", escape(payment.reference)))
    details += [
        ("Against invoice", f"{sale.invoice_number} dated {format_date_short(sale.sale_date)}"),
        ("Invoice total", money(sale.total, symbol=True)),
        ("Received to date", money(received_so_far, symbol=True)),
        ("Balance due after this payment", money(balance_after, symbol=True)),
    ]
    if payment.notes:
        details.append(("Note", lines(payment.notes)))
    detail_table = Table(
        [[Paragraph(k, s["muted"]), Paragraph(v, s["base"])] for k, v in details],
        colWidths=[55 * mm, PAGE_WIDTH - 55 * mm],
    )
    detail_table.setStyle(
        TableStyle(
            [("LINEBELOW", (0, 0), (-1, -1), 0.3, RULE), ("TOPPADDING", (0, 0), (-1, -1), 4)]
        )
    )

    story = [header, Spacer(1, 8 * mm), amount_box, Spacer(1, 6 * mm), detail_table]
    if payment.voided_at:
        reason = f" Reason: {escape(payment.void_reason)}" if payment.void_reason else ""
        story += [
            Spacer(1, 5 * mm),
            Paragraph(
                f"<font color='#b91c1c'><b>This payment was voided.</b>{reason}</font>", s["base"]
            ),
        ]
    story += [
        Spacer(1, 16 * mm),
        Paragraph(f"For <b>{escape(seller.get('name'))}</b>", s["right"]),
        Spacer(1, 12 * mm),
        Paragraph("Authorised signatory", s["right"]),
    ]
    canvas = numbered_canvas(
        "This is a computer-generated receipt. Prepared with PaviqBiz.",
        "VOIDED" if payment.voided_at else None,
    )
    doc.build(story, canvasmaker=canvas)
    return buffer.getvalue()
