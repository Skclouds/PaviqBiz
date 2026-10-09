"""The customer statement PDF (Phase 15): what was billed and received over a period, with a
running balance, then what is open today."""

import io
from decimal import Decimal
from typing import Any

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table

from app.documents.base import NAVY, RULE, SHADE, escape, lines, money, numbered_canvas, styles
from app.models.organization import Organization
from app.schemas.collection import StatementOut
from app.utils.dates import format_date_short

PAGE_WIDTH = A4[0] - 28 * mm


def _amount(value: Decimal | None) -> str:
    return money(value) if value is not None else ""


def _grid(rows: list[list[Any]], widths: list[float], *, numeric_from: int) -> Table:
    table = Table(rows, colWidths=widths, repeatRows=1)
    table.setStyle(
        [
            ("BACKGROUND", (0, 0), (-1, 0), SHADE),
            ("LINEBELOW", (0, 0), (-1, -1), 0.3, RULE),
            ("ALIGN", (numeric_from, 0), (-1, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]
    )
    return table


def build_statement_pdf(statement: StatementOut, organization: Organization) -> bytes:
    s = styles()
    customer = statement.customer
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"Statement of account: {customer.name}",
        author=organization.name,
        creator="PaviqBiz",
    )

    seller = [Paragraph(escape(organization.name), s["business"])]
    if organization.address:
        seller.append(Paragraph(lines(organization.address), s["base"]))
    place = ", ".join(p for p in (organization.city, organization.state) if p)
    if place:
        seller.append(Paragraph(escape(place), s["base"]))
    if organization.gstin:
        seller.append(Paragraph(f"GSTIN: <b>{escape(organization.gstin)}</b>", s["base"]))
    if organization.phone:
        seller.append(Paragraph(f"Phone: {escape(organization.phone)}", s["base"]))
    period = f"{format_date_short(statement.date_from)} to {format_date_short(statement.date_to)}"
    header = Table(
        [
            [
                seller,
                [
                    Paragraph("STATEMENT OF ACCOUNT", s["title"]),
                    Spacer(1, 2 * mm),
                    Paragraph(period, s["right"]),
                ],
            ]
        ],
        colWidths=[PAGE_WIDTH - 80 * mm, 80 * mm],
        style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)],
    )

    to_lines = [Paragraph("STATEMENT FOR", s["label"]), Paragraph(escape(customer.name), s["bold"])]
    if customer.address:
        to_lines.append(Paragraph(lines(customer.address), s["base"]))
    place = ", ".join(p for p in (customer.city, customer.state) if p)
    if place:
        to_lines.append(Paragraph(escape(place), s["base"]))
    if customer.gstin:
        to_lines.append(Paragraph(f"GSTIN: {escape(customer.gstin)}", s["base"]))
    if customer.phone:
        to_lines.append(Paragraph(f"Phone: {escape(customer.phone)}", s["base"]))

    summary = Table(
        [
            [
                Paragraph("Opening balance", s["muted"]),
                Paragraph(money(statement.opening_balance, symbol=True), s["right"]),
            ],
            [
                Paragraph("Billed in period", s["muted"]),
                Paragraph(money(statement.total_billed, symbol=True), s["right"]),
            ],
            [
                Paragraph("Received in period", s["muted"]),
                Paragraph(money(statement.total_received, symbol=True), s["right"]),
            ],
            [
                Paragraph("<b>Closing balance</b>", s["base"]),
                Paragraph(money(statement.closing_balance, symbol=True), s["right_bold"]),
            ],
        ],  # fmt: skip
        colWidths=[38 * mm, 34 * mm],
        style=[("LINEABOVE", (0, -1), (-1, -1), 0.6, NAVY)],
    )
    parties = Table(
        [[to_lines, summary]],
        colWidths=[PAGE_WIDTH - 74 * mm, 74 * mm],
        style=[
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("BOX", (0, 0), (0, 0), 0.4, RULE),
            ("LEFTPADDING", (0, 0), (0, 0), 6),
            ("TOPPADDING", (0, 0), (0, 0), 5),
            ("BOTTOMPADDING", (0, 0), (0, 0), 6),
        ],
    )

    rows: list[list[Any]] = [
        [Paragraph(h, s["label"]) for h in ("DATE", "PARTICULARS", "INVOICE")]
        + [Paragraph(h, s["label"]) for h in ("BILLED", "RECEIVED", "BALANCE")],
        [
            Paragraph(format_date_short(statement.date_from), s["small"]),
            Paragraph("Opening balance", s["small"]),
            "",
            "",
            "",
            Paragraph(money(statement.opening_balance), s["small_right"]),
        ],
    ]
    for entry in statement.entries:
        rows.append(
            [
                Paragraph(format_date_short(entry.date), s["small"]),
                Paragraph(escape(entry.description), s["small"]),
                Paragraph(escape(entry.reference), s["small"]),
                Paragraph(_amount(entry.debit), s["small_right"]),
                Paragraph(_amount(entry.credit), s["small_right"]),
                Paragraph(money(entry.balance), s["small_right"]),
            ]
        )
    rows.append(
        [
            "",
            Paragraph("<b>Closing balance</b>", s["small"]),
            "",
            Paragraph(f"<b>{money(statement.total_billed)}</b>", s["small_right"]),
            Paragraph(f"<b>{money(statement.total_received)}</b>", s["small_right"]),
            Paragraph(f"<b>{money(statement.closing_balance)}</b>", s["small_right"]),
        ]
    )
    ledger = _grid(rows, [20 * mm, 62 * mm, 24 * mm, 25 * mm, 25 * mm, 26 * mm], numeric_from=3)

    story: list[Any] = [header, Spacer(1, 6 * mm), parties, Spacer(1, 5 * mm), ledger]

    as_of = format_date_short(statement.as_of)
    if statement.open_invoices:
        open_rows: list[list[Any]] = [
            [Paragraph(h, s["label"]) for h in ("INVOICE", "DATE", "DUE")]
            + [Paragraph(h, s["label"]) for h in ("TOTAL", "PAID", "BALANCE", "DAYS LATE")]
        ]
        for invoice in statement.open_invoices:
            open_rows.append(
                [
                    Paragraph(escape(invoice.invoice_number), s["small"]),
                    Paragraph(format_date_short(invoice.sale_date), s["small"]),
                    Paragraph(
                        format_date_short(invoice.due_date) if invoice.due_date else "—",
                        s["small"],
                    ),
                    Paragraph(money(invoice.total), s["small_right"]),
                    Paragraph(money(invoice.paid), s["small_right"]),
                    Paragraph(money(invoice.balance), s["small_right"]),
                    Paragraph(str(invoice.days_overdue or ""), s["small_right"]),
                ]
            )
        ageing = statement.ageing
        ageing_table = _grid(
            [
                [
                    Paragraph(h, s["label"])
                    for h in ("NOT YET DUE", "1–30 DAYS", "31–60", "61–90", "OVER 90", "TOTAL DUE")
                ],
                [
                    Paragraph(money(v), s["small_right"])
                    for v in (
                        ageing.not_due,
                        ageing.d1_30,
                        ageing.d31_60,
                        ageing.d61_90,
                        ageing.over_90,
                        statement.outstanding,
                    )
                ],
            ],  # fmt: skip
            [PAGE_WIDTH / 6] * 6,
            numeric_from=0,
        )
        story += [
            Spacer(1, 6 * mm),
            KeepTogether(
                [
                    Paragraph(f"OPEN INVOICES AS OF {as_of.upper()}", s["label"]),
                    Spacer(1, 1.5 * mm),
                    _grid(
                        open_rows,
                        [24 * mm, 22 * mm, 22 * mm, 26 * mm, 26 * mm, 26 * mm, 36 * mm],
                        numeric_from=3,
                    ),
                    Spacer(1, 3 * mm),
                    ageing_table,
                ]
            ),
        ]
    else:
        story += [
            Spacer(1, 5 * mm),
            Paragraph(f"Nothing is due as of {as_of}. Thank you!", s["base"]),
        ]

    if organization.bank_details and statement.outstanding > 0:
        story += [
            Spacer(1, 5 * mm),
            Paragraph("PAYMENT DETAILS", s["label"]),
            Paragraph(lines(organization.bank_details), s["base"]),
        ]
    story += [
        Spacer(1, 5 * mm),
        Paragraph(
            "Please check this statement and let us know of any difference within 15 days.",
            s["muted"],
        ),
    ]
    canvas = numbered_canvas(
        "This is a computer-generated statement. Prepared with PaviqBiz.", None
    )
    doc.build(story, canvasmaker=canvas)
    return buffer.getvalue()
