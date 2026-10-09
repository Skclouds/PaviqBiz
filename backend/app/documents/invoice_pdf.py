"""The invoice PDF, rendered from a saved sale.

Everything printed comes from persisted data: the sale's lines and stored amounts, and the
seller/buyer snapshot taken when the sale was saved. Bank details and terms come from the
business's current invoice settings (payment instructions should be up to date). Laid out to
carry the particulars of CGST Rule 46 for a registered business.
"""

import io
from collections import defaultdict
from decimal import Decimal
from typing import Any

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.documents.base import (
    NAVY,
    RULE,
    SHADE,
    escape,
    lines,
    money,
    numbered_canvas,
    quantity,
    styles,
)
from app.documents.receipt_pdf import METHOD_LABEL
from app.models.organization import Organization
from app.models.sale import Sale, SaleStatus
from app.utils.amount_words import amount_in_words
from app.utils.dates import format_date_short
from app.utils.gst import SupplyType, state_label

PAGE_WIDTH = A4[0] - 28 * mm


def _party_block(heading: str, party: dict[str, str | None] | None, fallback: str) -> list[Any]:
    s = styles()
    if not party:
        return [Paragraph(heading, s["label"]), Paragraph(fallback, s["bold"])]
    place = ", ".join(p for p in (party.get("city"), party.get("state")) if p)
    if party.get("state_code") and party.get("state"):
        place += f" ({party['state_code']})"
    rows = [
        Paragraph(heading, s["label"]),
        Paragraph(escape(party.get("name")) or fallback, s["bold"]),
    ]
    if party.get("address"):
        rows.append(Paragraph(lines(party["address"]), s["base"]))
    if place:
        rows.append(Paragraph(escape(place), s["base"]))
    if party.get("gstin"):
        rows.append(Paragraph(f"GSTIN: <b>{escape(party['gstin'])}</b>", s["base"]))
    contact = " · ".join(p for p in (party.get("phone"), party.get("email")) if p)
    if contact:
        rows.append(Paragraph(escape(contact), s["muted"]))
    return rows


def _header_row(labels: list[str], *, numeric_from: int) -> list[Any]:
    """Bold column headings; numeric columns (from `numeric_from` on) align right like their
    values."""
    s = styles()
    return [
        Paragraph(f"<b>{label}</b>", s["small_right"] if i >= numeric_from else s["small"])
        for i, label in enumerate(labels)
    ]


def _header(sale: Sale) -> Table:
    s = styles()
    seller = sale.seller
    left = [Paragraph(escape(seller.get("name")), s["business"])]
    for text in _party_block("", seller, "")[2:]:  # address, place, GSTIN, contact
        left.append(text)

    meta = [
        ("Invoice no.", sale.invoice_number),
        ("Invoice date", format_date_short(sale.sale_date)),
    ]
    if sale.due_date:
        meta.append(("Due date", format_date_short(sale.due_date)))
    if sale.place_of_supply:
        meta.append(("Place of supply", state_label(sale.place_of_supply) or ""))
    meta.append(("Reverse charge", "No"))
    meta_table = Table(
        [[Paragraph(k, s["muted"]), Paragraph(escape(v), s["right_bold"])] for k, v in meta],
        colWidths=[28 * mm, 42 * mm],
        style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOTTOMPADDING", (0, 0), (-1, -1), 1)],
    )
    right = [Paragraph(sale.invoice_title.upper(), s["title"]), Spacer(1, 3 * mm), meta_table]
    return Table(
        [[left, right]],
        colWidths=[PAGE_WIDTH - 72 * mm, 72 * mm],
        style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)],
    )


def _items(sale: Sale) -> Table:
    s = styles()
    head = ["#", "Item", "HSN/SAC", "Qty", "Rate", "Disc.", "Taxable", "GST", "Amount"]
    rows: list[list[Any]] = [_header_row(head, numeric_from=4)]
    for i, item in enumerate(sale.items, start=1):
        qty = quantity(item.quantity) + (f" {escape(item.unit)}" if item.unit else "")
        rows.append(
            [
                Paragraph(str(i), s["small"]),
                Paragraph(escape(item.description), s["base"]),
                Paragraph(item.hsn_code or "—", s["small"]),
                Paragraph(qty, s["small"]),
                Paragraph(money(item.unit_price), s["right"]),
                Paragraph(money(item.discount) if item.discount else "—", s["right"]),
                Paragraph(money(item.taxable_amount), s["right"]),
                Paragraph(f"{quantity(item.tax_rate)}%", s["right"]),
                Paragraph(money(item.total), s["right_bold"]),
            ]
        )
    widths = [7, 47, 19, 17, 19, 15, 22, 12, 24]
    table = Table(rows, colWidths=[w * mm for w in widths], repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SHADE),
                ("LINEBELOW", (0, 0), (-1, 0), 0.6, NAVY),
                ("LINEBELOW", (0, 1), (-1, -1), 0.3, RULE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    return table


def _tax_summary(sale: Sale) -> Table | None:
    """GST by rate: taxable value and each component, as stored on the lines."""
    if sale.tax_total <= 0:
        return None
    s = styles()
    by_rate: dict[Decimal, list[Decimal]] = defaultdict(lambda: [Decimal("0")] * 4)
    for item in sale.items:
        row = by_rate[item.tax_rate]
        for i, value in enumerate(
            (item.taxable_amount, item.cgst_amount, item.sgst_amount, item.igst_amount)
        ):
            row[i] += value
    inter = sale.supply_type == SupplyType.INTER
    state_tax = sale.state_tax_name
    head = ["GST rate", "Taxable value"] + (
        ["IGST"] if inter else ["CGST", state_tax]
    ) + ["Total tax"]  # fmt: skip
    rows: list[list[Any]] = [_header_row(head, numeric_from=1)]
    for rate in sorted(by_rate):
        taxable, cgst, sgst, igst = by_rate[rate]
        half = quantity(rate / 2)
        rate_text = f"{quantity(rate)}%"
        if not inter:  # e.g. "18%" over "9% + 9%"
            rate_text += f"<br/><font color='#6b7280' size='6.5'>{half}% + {half}%</font>"
        cells = [Paragraph(rate_text, s["small"]), Paragraph(money(taxable), s["right"])]
        if inter:
            cells.append(Paragraph(money(igst), s["right"]))
        else:
            cells += [Paragraph(money(cgst), s["right"]), Paragraph(money(sgst), s["right"])]
        cells.append(Paragraph(money(cgst + sgst + igst), s["right_bold"]))
        rows.append(cells)
    # Fits the left column next to the totals box (110 mm).
    widths = [18, 28] + ([36] if inter else [21, 21]) + [22]
    return Table(
        rows,
        colWidths=[w * mm for w in widths],
        hAlign="LEFT",
        style=[
            ("BACKGROUND", (0, 0), (-1, 0), SHADE),
            ("LINEBELOW", (0, 0), (-1, -1), 0.3, RULE),
            ("TOPPADDING", (0, 0), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ],
    )


def _totals(sale: Sale) -> Table:
    s = styles()
    rows: list[tuple[str, str, bool]] = [("Subtotal", money(sale.subtotal), False)]
    if sale.discount_total:
        rows.append(("Discount", f"-{money(sale.discount_total)}", False))
    rows.append(("Taxable value", money(sale.subtotal - sale.discount_total), False))
    if sale.supply_type == SupplyType.INTER:
        if sale.igst_total:
            rows.append(("IGST", money(sale.igst_total), False))
    elif sale.tax_total:
        rows.append(("CGST", money(sale.cgst_total), False))
        rows.append((sale.state_tax_name, money(sale.sgst_total), False))
    rows.append(("Total", money(sale.total, symbol=True), True))
    if sale.status == SaleStatus.COMPLETED:
        rows.append(("Received", money(sale.amount_paid), False))
        rows.append(("Balance due", money(sale.balance_due, symbol=True), True))
    table = Table(
        [
            [
                Paragraph(label, s["bold" if strong else "base"]),
                Paragraph(value, s["right_bold" if strong else "right"]),
            ]
            for label, value, strong in rows
        ],  # fmt: skip
        colWidths=[34 * mm, 36 * mm],
        hAlign="RIGHT",
    )
    style: list[tuple[Any, ...]] = [
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
    ]
    for i, (_, _, strong) in enumerate(rows):
        if strong:
            style += [("LINEABOVE", (0, i), (-1, i), 0.6, NAVY)]
    table.setStyle(TableStyle(style))
    return table


def _payments(sale: Sale) -> list[Any]:
    s = styles()
    received = [p for p in sale.payments if p.voided_at is None]
    if not received:
        return []
    rows = [
        [
            Paragraph(format_date_short(p.payment_date), s["small"]),
            Paragraph(METHOD_LABEL.get(p.method, p.method), s["small"]),
            Paragraph(escape(p.reference) or "", s["small"]),
            Paragraph(money(p.amount), s["right"]),
        ]
        for p in received
    ]
    return [
        Spacer(1, 4 * mm),
        Paragraph("PAYMENTS RECEIVED", s["label"]),
        Table(
            rows,
            colWidths=[28 * mm, 30 * mm, 50 * mm, 30 * mm],
            hAlign="LEFT",
            style=[("LINEBELOW", (0, 0), (-1, -1), 0.3, RULE)],
        ),
    ]


def build_invoice_pdf(sale: Sale, organization: Organization) -> bytes:
    s = styles()
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"{sale.invoice_title} {sale.invoice_number}",
        author=sale.seller.get("name") or "",
        creator="PaviqBiz",
    )
    story: list[Any] = [_header(sale), Spacer(1, 6 * mm)]

    bill_to = _party_block("BILL TO", sale.buyer, "Walk-in customer")
    story.append(
        Table(
            [[bill_to]],
            colWidths=[PAGE_WIDTH],
            style=[
                ("BOX", (0, 0), (-1, -1), 0.4, RULE),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ],
        )
    )
    story += [Spacer(1, 5 * mm), _items(sale), Spacer(1, 4 * mm)]

    summary = _tax_summary(sale)
    words = Paragraph(
        f"<font color='#6b7280'>Amount in words</font><br/><b>{amount_in_words(sale.total)}</b>",
        s["base"],
    )
    left = [words] + ([Spacer(1, 3 * mm), summary] if summary else [])
    story.append(
        KeepTogether(
            Table(
                [[left, _totals(sale)]],
                colWidths=[PAGE_WIDTH - 72 * mm, 72 * mm],
                style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)],
            )
        )
    )
    story += _payments(sale)

    if sale.notes:
        story += [
            Spacer(1, 4 * mm),
            Paragraph("NOTES", s["label"]),
            Paragraph(lines(sale.notes), s["base"]),
        ]
    footer_blocks = []
    if organization.bank_details:
        footer_blocks += [
            Paragraph("PAYMENT DETAILS", s["label"]),
            Paragraph(lines(organization.bank_details), s["base"]),
            Spacer(1, 3 * mm),
        ]
    if organization.invoice_terms:
        footer_blocks += [
            Paragraph("TERMS", s["label"]),
            Paragraph(lines(organization.invoice_terms), s["small"]),
        ]
    signature = [
        Paragraph(f"For <b>{escape(sale.seller.get('name'))}</b>", s["right"]),
        Spacer(1, 14 * mm),
        Paragraph("Authorised signatory", s["right"]),
    ]
    story += [
        Spacer(1, 6 * mm),
        KeepTogether(
            Table(
                [[footer_blocks or [Spacer(1, 1)], signature]],
                colWidths=[PAGE_WIDTH - 62 * mm, 62 * mm],
                style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)],
            )
        ),
    ]
    if sale.status == SaleStatus.CANCELLED:
        reason = f" Reason: {escape(sale.cancel_reason)}" if sale.cancel_reason else ""
        story += [
            Spacer(1, 4 * mm),
            Paragraph(
                f"<font color='#b91c1c'><b>This invoice was cancelled.</b>{reason}</font>",
                s["base"],
            ),
        ]

    canvas = numbered_canvas(
        "This is a computer-generated invoice. Prepared with PaviqBiz.",
        "CANCELLED" if sale.status == SaleStatus.CANCELLED else None,
    )
    doc.build(story, canvasmaker=canvas)
    return buffer.getvalue()
