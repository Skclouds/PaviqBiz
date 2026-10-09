"""Builds reports as generic tables (see app/schemas/report.py)."""

from collections.abc import Sequence
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.core.exceptions import FieldValidationError, PermissionDeniedError
from app.core.permissions import Permission
from app.models.payment import PaymentMethod
from app.models.purchase import PURCHASE_PREFIX
from app.repositories.purchase_repository import PurchaseRepository
from app.repositories.report_repository import MAX_ROWS, ReportRepository
from app.repositories.sale_repository import SaleRepository
from app.schemas.purchase import PurchaseTotalsParams
from app.schemas.report import (
    Cell,
    ColumnType,
    ExpensesReportParams,
    PaymentsReportParams,
    PurchasesReportParams,
    RangeParams,
    ReportColumn,
    ReportOut,
    SalesReportParams,
)
from app.schemas.sale import SalesSummaryParams
from app.services.context import TenantContext
from app.utils.gst import SupplyType, state_label
from app.utils.money import business_today, format_quantity, round_money

GST_DISCLAIMER = (
    "Prepared by PaviqBiz from your saved sales to help with GSTR-1. It is not a filed return: "
    "check it with your CA before filing."
)
MAX_RANGE_DAYS = 3 * 366
MAX_DAILY_DAYS = 92
WALK_IN = "Walk-in customers"
INPUT_GST_NOTE = (
    "Input GST as entered from your suppliers' bills. Match it against GSTR-2B before claiming: "
    "your CA decides what is eligible."
)
COST_NOTE = (
    "Cost is the product's cost price when each item was sold (from purchase bills, or set by "
    "hand). Items sold without a known cost are left out of gross profit."
)

METHOD_LABEL = {
    PaymentMethod.CASH: "Cash",
    PaymentMethod.UPI: "UPI",
    PaymentMethod.CARD: "Card",
    PaymentMethod.BANK_TRANSFER: "Bank transfer",
    PaymentMethod.CHEQUE: "Cheque",
    PaymentMethod.OTHER: "Other",
}

T, M, N, Q, D, MO, P = (
    ColumnType.TEXT,
    ColumnType.MONEY,
    ColumnType.NUMBER,
    ColumnType.QUANTITY,
    ColumnType.DATE,
    ColumnType.MONTH,
    ColumnType.PERCENT,
)


def _plural(count: int, word: str) -> str:
    return f"{count} {word}{'' if count == 1 else 's'}"


def _money(value: Any) -> str:
    return f"{Decimal(value or 0):.2f}"


def _col(key: str, label: str, type_: ColumnType = ColumnType.TEXT) -> ReportColumn:
    return ReportColumn(key=key, label=label, type=type_)


def _date_column(unit: str, label: str = "") -> ReportColumn:
    return _col(
        "period", label or ("Date" if unit == "day" else "Month"), D if unit == "day" else MO
    )


def _totals(columns: list[ReportColumn], rows: list[dict[str, Cell]]) -> dict[str, Cell]:
    """Sums the money and count columns; the first column says "Total"."""
    totals: dict[str, Cell] = {columns[0].key: "Total"}
    for column in columns[1:]:
        if not column.summed:
            continue
        if column.type is ColumnType.MONEY:
            totals[column.key] = _money(sum(Decimal(str(r[column.key])) for r in rows))
        elif column.type is ColumnType.NUMBER:
            totals[column.key] = sum(int(r[column.key] or 0) for r in rows)
    return totals


def _percent(part: Decimal, whole: Decimal) -> str | None:
    """Share as a percentage string with 1 decimal place ("37.5"), or None when whole is 0."""
    if not whole:
        return None
    return format_quantity(round_money(part * 100 / whole).quantize(Decimal("0.1")))


def _cap(rows: Sequence[Any], notes: list[str]) -> Sequence[Any]:
    if len(rows) > MAX_ROWS:
        notes.append(f"Only the largest {MAX_ROWS:,} rows are shown; totals cover those rows.")
        return rows[:MAX_ROWS]
    return rows


class ReportService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.repo = ReportRepository(db, ctx.organization.id)

    # ---- validation ---------------------------------------------------------------------

    @staticmethod
    def _check_range(params: RangeParams, *, daily: bool = False) -> None:
        if params.date_to < params.date_from:
            raise FieldValidationError([("date_to", "Must be on or after the start date")])
        days = (params.date_to - params.date_from).days + 1
        if days > MAX_RANGE_DAYS:
            raise FieldValidationError([("date_from", "Pick a range of up to 3 years")])
        if daily and days > MAX_DAILY_DAYS:
            raise FieldValidationError(
                [("group_by", "Day-by-day covers up to 92 days. Group by month instead.")]
            )

    def _report(
        self,
        kind: str,
        title: str,
        params: RangeParams | None,
        group_by: str | None,
        columns: list[ReportColumn],
        rows: list[dict[str, Cell]],
        notes: list[str],
        *,
        totals: bool = True,
    ) -> ReportOut:
        return ReportOut(
            kind=kind,
            title=title,
            date_from=params.date_from if params else None,
            date_to=params.date_to if params else None,
            group_by=group_by,
            columns=columns,
            rows=rows,
            totals=_totals(columns, rows) if totals and rows else None,
            notes=notes,
        )

    # ---- reports ------------------------------------------------------------------------

    def sales(self, params: SalesReportParams) -> ReportOut:
        g = params.group_by
        self._check_range(params, daily=g == "day")
        notes = ["Completed sales only; cancelled sales are left out."]
        sale_cols = [
            _col("sales", "Sales", N),
            _col("discount", "Discount", M),
            _col("taxable", "Taxable value", M),
            _col("gst", "GST", M),
            _col("total", "Total", M),
            _col("due", "Still due", M),
        ]

        def sale_values(r: Any) -> dict[str, Cell]:
            count, discount, taxable, gst, total, due = r
            return {
                "sales": int(count),
                "discount": _money(discount),
                "taxable": _money(taxable),
                "gst": _money(gst),
                "total": _money(total),
                "due": _money(due),
            }

        if g in ("day", "month"):
            columns = [_date_column(g), *sale_cols]
            rows = [
                {"period": r[0].isoformat(), **sale_values(r[1:])}
                for r in self.repo.sales_by_date(params.date_from, params.date_to, g)
            ]
            title = "Sales by day" if g == "day" else "Sales by month"
        elif g == "customer":
            columns = [_col("customer", "Customer"), *sale_cols]
            data = _cap(self.repo.sales_by_customer(params.date_from, params.date_to), notes)
            rows = [{"customer": r[1] if r[0] else WALK_IN, **sale_values(r[2:])} for r in data]
            title = "Sales by customer"
        elif g == "profit":
            title, columns, rows = self._profit_report(params, notes)
        elif g == "product":
            columns = [
                _col("item", "Item"),
                _col("quantity", "Quantity", Q),
                _col("unit", "Unit"),
                _col("taxable", "Taxable value", M),
                _col("gst", "GST", M),
                _col("total", "Total", M),
            ]
            data = _cap(self.repo.sales_by_product(params.date_from, params.date_to), notes)
            rows = [
                {
                    "item": name,
                    "quantity": format_quantity(Decimal(qty)),
                    "unit": unit,
                    "taxable": _money(taxable),
                    "gst": _money(gst),
                    "total": _money(total),
                }
                for name, unit, qty, taxable, gst, total in data
            ]
            notes.append("Taxable value is after line discounts and before GST.")
            title = "Sales by item"
        else:
            title, columns, rows = self._gst_report(g, params, notes)
        return self._report("sales", title, params, g, columns, rows, notes)

    def _ensure_can_see_costs(self) -> None:
        if not self.ctx.can(Permission.PURCHASES_VIEW):
            raise PermissionDeniedError("Only an owner can see costs and profit.")

    def _profit_report(
        self, params: SalesReportParams, notes: list[str]
    ) -> tuple[str, list[ReportColumn], list[dict[str, Cell]]]:
        self._ensure_can_see_costs()
        columns = [
            _col("item", "Item"),
            _col("quantity", "Quantity sold", Q),
            _col("unit", "Unit"),
            _col("sales", "Sales value", M),
            _col("costed", "Sales with known cost", M),
            _col("cost", "Cost of goods", M),
            _col("profit", "Gross profit", M),
            ReportColumn(key="margin", label="Margin", type=P, summed=False),
        ]
        rows: list[dict[str, Cell]] = []
        data = _cap(self.repo.profit_by_item(params.date_from, params.date_to), notes)
        for name, unit, qty, sales, costed, cost in data:
            costed, cost = Decimal(costed), Decimal(cost)
            rows.append(
                {
                    "item": name,
                    "quantity": format_quantity(Decimal(qty)),
                    "unit": unit,
                    "sales": _money(sales),
                    "costed": _money(costed),
                    "cost": _money(cost),
                    "profit": _money(costed - cost),
                    "margin": _percent(costed - cost, costed),
                }
            )
        notes.append("Values are before GST. " + COST_NOTE)
        if any(r["costed"] != r["sales"] for r in rows):
            notes.append(
                "Where 'Sales with known cost' is less than 'Sales value', some of that item "
                "was sold before its cost was known; only the costed part counts as profit."
            )
        return "Gross profit by item", columns, rows

    def _gst_report(
        self, g: str, params: SalesReportParams, notes: list[str]
    ) -> tuple[str, list[ReportColumn], list[dict[str, Cell]]]:
        """GST views built from the split stored on each sale line (Phase 12)."""
        f, t = params.date_from, params.date_to
        notes.append(GST_DISCLAIMER)
        rows: list[dict[str, Cell]] = []
        if g == "gst_rate":
            columns = [
                _col("rate", "GST rate", P),
                _col("lines", "Lines", N),
                _col("taxable", "Taxable value", M),
                _col("cgst", "CGST", M),
                _col("sgst", "SGST/UTGST", M),
                _col("igst", "IGST", M),
                _col("gst", "Total GST", M),
                _col("total", "Total", M),
            ]
            for rate, lines, taxable, cgst, sgst, igst, gst, total in self.repo.sales_by_gst_rate(
                f, t
            ):
                rows.append(
                    {
                        "rate": format_quantity(Decimal(rate)),
                        "lines": int(lines),
                        "taxable": _money(taxable),
                        "cgst": _money(cgst),
                        "sgst": _money(sgst),
                        "igst": _money(igst),
                        "gst": _money(gst),
                        "total": _money(total),
                    }
                )
            return "GST summary (sales)", columns, rows

        tax_cols = [
            _col("taxable", "Taxable value", M),
            _col("igst", "IGST", M),
            _col("cgst", "CGST", M),
            _col("sgst", "SGST/UTGST", M),
        ]

        def taxes(taxable: Any, igst: Any, cgst: Any, sgst: Any) -> dict[str, Cell]:
            return {
                "taxable": _money(taxable),
                "igst": _money(igst),
                "cgst": _money(cgst),
                "sgst": _money(sgst),
            }

        if g == "gst_b2b":
            columns = [
                _col("gstin", "Customer GSTIN"),
                _col("customer", "Customer"),
                _col("invoice", "Invoice no."),
                _col("date", "Invoice date", D),
                _col("value", "Invoice value", M),
                _col("pos", "Place of supply"),
                _col("rate", "Rate", P),
                *tax_cols,
            ]
            data = _cap(self.repo.gst_b2b(f, t), notes)
            for gstin, name, invoice, day, value, pos, rate, *amounts in data:
                rows.append(
                    {
                        "gstin": gstin,
                        "customer": name,
                        "invoice": invoice,
                        "date": day.isoformat(),
                        "value": _money(value),
                        "pos": state_label(pos),
                        "rate": format_quantity(Decimal(rate)),
                        **taxes(*amounts),
                    }
                )
            # The invoice value repeats on each rate row of an invoice: don't total it.
            columns[4] = ReportColumn(key="value", label="Invoice value", type=M, summed=False)
            return "B2B invoices (GSTR-1 4A)", columns, rows

        if g == "gst_b2c":
            columns = [
                _col("pos", "Place of supply"),
                _col("type", "Supply"),
                _col("rate", "Rate", P),
                *tax_cols,
            ]
            for pos, kind, rate, *amounts in self.repo.gst_b2c(f, t):
                rows.append(
                    {
                        "pos": state_label(pos) or "Not set",
                        "type": "Inter-state" if kind == SupplyType.INTER else "Intra-state",
                        "rate": format_quantity(Decimal(rate)),
                        **taxes(*amounts),
                    }
                )
            notes.append(
                "Large inter-state invoices to unregistered buyers may need to be reported "
                "invoice-wise (B2CL) instead. Your CA will know the current limit."
            )
            return "B2C sales by place of supply (GSTR-1 7)", columns, rows

        columns = [
            _col("type", "Type"),
            _col("hsn", "HSN/SAC"),
            _col("description", "Description"),
            _col("uqc", "Unit"),
            _col("quantity", "Quantity", Q),
            _col("rate", "Rate", P),
            *tax_cols,
            _col("value", "Total value", M),
        ]
        data = _cap(self.repo.gst_hsn(f, t), notes)
        for is_b2b, hsn, description, unit, qty, rate, *amounts, value in data:
            rows.append(
                {
                    "type": "B2B" if is_b2b else "B2C",
                    "hsn": hsn or "Not set",
                    "description": description,
                    "uqc": unit,
                    "quantity": format_quantity(Decimal(qty)),
                    "rate": format_quantity(Decimal(rate)),
                    **taxes(*amounts),
                    "value": _money(value),
                }
            )
        if any(r["hsn"] == "Not set" for r in rows):
            notes.append("Some items have no HSN/SAC code. Add it to the product for future sales.")
        notes.append(
            "Map units to GST UQC codes (e.g. pcs → NOS, kg → KGS) when you file. "
            "Services are reported without quantity."
        )
        return "HSN summary (GSTR-1 12)", columns, rows

    def payments(self, params: PaymentsReportParams) -> ReportOut:
        g = params.group_by
        self._check_range(params, daily=g == "day")
        notes = ["Voided payments are left out. Dated by when the money was received."]
        data = _cap(self.repo.payments_grouped(params.date_from, params.date_to, g), notes)
        if g in ("day", "month"):
            first = _date_column(g)
            labels = [r[1].isoformat() for r in data]
        elif g == "method":
            first = _col("period", "Method")
            labels = [METHOD_LABEL[PaymentMethod(r[1])] for r in data]
        else:
            first = _col("period", "Customer")
            labels = [r[1] if r[0] else WALK_IN for r in data]
        columns = [first, _col("payments", "Payments", N), _col("amount", "Amount", M)]
        rows: list[dict[str, Cell]] = [
            {"period": label, "payments": int(r[2]), "amount": _money(r[3])}
            for label, r in zip(labels, data, strict=True)
        ]
        title = {
            "day": "Payments by day",
            "month": "Payments by month",
            "method": "Payments by method",
            "customer": "Payments by customer",
        }[g]
        return self._report("payments", title, params, g, columns, rows, notes)

    def expenses(self, params: ExpensesReportParams) -> ReportOut:
        g = params.group_by
        self._check_range(params, daily=g == "day")
        notes = ["GST is the input tax you recorded on bills (included in the amount)."]
        data = self.repo.expenses_grouped(params.date_from, params.date_to, g)
        if g in ("day", "month"):
            first = _date_column(g)
            labels = [r[1].isoformat() for r in data]
        elif g == "method":
            first = _col("period", "Paid by")
            labels = [METHOD_LABEL[PaymentMethod(r[1])] for r in data]
        else:
            first = _col("period", "Category")
            labels = [str(r[1]) for r in data]
        columns = [
            first,
            _col("expenses", "Expenses", N),
            _col("amount", "Amount", M),
            _col("gst", "GST (input)", M),
        ]
        rows: list[dict[str, Cell]] = [
            {"period": label, "expenses": int(r[2]), "amount": _money(r[3]), "gst": _money(r[4])}
            for label, r in zip(labels, data, strict=True)
        ]
        title = {
            "category": "Expenses by category",
            "month": "Expenses by month",
            "day": "Expenses by day",
            "method": "Expenses by payment method",
        }[g]
        return self._report("expenses", title, params, g, columns, rows, notes)

    def purchases(self, params: PurchasesReportParams) -> ReportOut:
        self._ensure_can_see_costs()
        g = params.group_by
        self._check_range(params, daily=g == "day")
        f, t = params.date_from, params.date_to
        notes = ["Completed purchase bills only, by bill date; cancelled bills are left out."]
        bill_cols = [
            _col("bills", "Bills", N),
            _col("taxable", "Taxable value", M),
            _col("gst", "GST paid (input)", M),
            _col("total", "Total", M),
            _col("owed", "Still owed", M),
        ]

        def bill_values(r: Any) -> dict[str, Cell]:
            count, taxable, gst, total, owed = r
            return {
                "bills": int(count),
                "taxable": _money(taxable),
                "gst": _money(gst),
                "total": _money(total),
                "owed": _money(owed),
            }

        rows: list[dict[str, Cell]]
        if g in ("day", "month"):
            columns = [_date_column(g), *bill_cols]
            rows = [
                {"period": r[0].isoformat(), **bill_values(r[1:])}
                for r in self.repo.purchases_by_date(f, t, g)
            ]
            title = "Purchases by day" if g == "day" else "Purchases by month"
        elif g == "supplier":
            columns = [_col("supplier", "Supplier"), _col("gstin", "GSTIN"), *bill_cols]
            data = _cap(self.repo.purchases_by_supplier(f, t), notes)
            rows = [{"supplier": r[0], "gstin": r[1], **bill_values(r[2:])} for r in data]
            title = "Purchases by supplier"
        elif g == "item":
            columns = [
                _col("item", "Item"),
                _col("quantity", "Quantity", Q),
                _col("unit", "Unit"),
                _col("taxable", "Taxable value", M),
                _col("gst", "GST paid", M),
                _col("total", "Total", M),
            ]
            data = _cap(self.repo.purchases_by_item(f, t), notes)
            rows = [
                {
                    "item": name,
                    "quantity": format_quantity(Decimal(qty)),
                    "unit": unit,
                    "taxable": _money(taxable),
                    "gst": _money(gst),
                    "total": _money(total),
                }
                for name, unit, qty, taxable, gst, total in data
            ]
            title = "Purchases by item"
        elif g == "gst_rate":
            columns = [
                _col("rate", "GST rate", P),
                _col("lines", "Lines", N),
                _col("taxable", "Taxable value", M),
                _col("cgst", "CGST", M),
                _col("sgst", "SGST/UTGST", M),
                _col("igst", "IGST", M),
                _col("gst", "Total GST", M),
                _col("total", "Total", M),
            ]
            rows = [
                {
                    "rate": format_quantity(Decimal(rate)),
                    "lines": int(lines),
                    "taxable": _money(taxable),
                    "cgst": _money(cgst),
                    "sgst": _money(sgst),
                    "igst": _money(igst),
                    "gst": _money(gst),
                    "total": _money(total),
                }
                for rate, lines, taxable, cgst, sgst, igst, gst, total in (
                    self.repo.purchases_by_gst_rate(f, t)
                )
            ]
            notes.append(INPUT_GST_NOTE)
            title = "Input GST by rate (purchases)"
        else:  # gst_bills
            columns = [
                _col("gstin", "Supplier GSTIN"),
                _col("supplier", "Supplier"),
                _col("bill", "Bill no."),
                _col("number", "Our ref."),
                _col("date", "Bill date", D),
                _col("rate", "Rate", P),
                _col("taxable", "Taxable value", M),
                _col("igst", "IGST", M),
                _col("cgst", "CGST", M),
                _col("sgst", "SGST/UTGST", M),
            ]
            data = _cap(self.repo.purchase_bills_gst(f, t), notes)
            rows = [
                {
                    "gstin": gstin,
                    "supplier": name,
                    "bill": bill or "Not entered",
                    "number": f"{PURCHASE_PREFIX}{number:04d}",
                    "date": day.isoformat(),
                    "rate": format_quantity(Decimal(rate)),
                    "taxable": _money(taxable),
                    "igst": _money(igst),
                    "cgst": _money(cgst),
                    "sgst": _money(sgst),
                }
                for gstin, name, bill, number, day, rate, taxable, igst, cgst, sgst in data
            ]
            notes.append(INPUT_GST_NOTE)
            notes.append("Bills from suppliers without a GSTIN carry no claimable input GST.")
            title = "Bills from registered suppliers (for GSTR-2B matching)"
        return self._report("purchases", title, params, g, columns, rows, notes)

    def payables(self) -> ReportOut:
        self._ensure_can_see_costs()
        today = business_today()
        notes = [
            f"As of {today:%d %b %Y}. What you owe suppliers on completed bills. Days late are "
            "counted from each bill's due date; bills without a due date are shown as not yet due."
        ]
        columns = [
            _col("supplier", "Supplier"),
            _col("phone", "Phone"),
            _col("bills", "Bills", N),
            _col("owed", "You owe", M),
            _col("not_due", "Not yet due", M),
            _col("d1_30", "1–30 days late", M),
            _col("d31_60", "31–60 days", M),
            _col("d61_90", "61–90 days", M),
            _col("d90", "Over 90 days", M),
        ]
        data = _cap(self.repo.payables_aging(today), notes)
        rows: list[dict[str, Cell]] = [
            {
                "supplier": r[0],
                "phone": r[1],
                "bills": int(r[2]),
                "owed": _money(r[3]),
                "not_due": _money(r[4]),
                "d1_30": _money(r[5]),
                "d31_60": _money(r[6]),
                "d61_90": _money(r[7]),
                "d90": _money(r[8]),
            }
            for r in data
        ]
        return self._report("payables", "Payables & ageing", None, None, columns, rows, notes)

    def dues(self) -> ReportOut:
        today = business_today()
        notes = [
            f"As of {today:%d %b %Y}. Days late are counted from each sale's due date; "
            "sales without a due date are shown as not yet due."
        ]
        columns = [
            _col("customer", "Customer"),
            _col("phone", "Phone"),
            _col("sales", "Sales", N),
            _col("outstanding", "Outstanding", M),
            _col("not_due", "Not yet due", M),
            _col("d1_30", "1–30 days late", M),
            _col("d31_60", "31–60 days", M),
            _col("d61_90", "61–90 days", M),
            _col("d90", "Over 90 days", M),
        ]
        data = _cap(self.repo.dues_aging(today), notes)
        rows: list[dict[str, Cell]] = [
            {
                "customer": r[1] if r[0] else WALK_IN,
                "phone": r[2],
                "sales": int(r[3]),
                "outstanding": _money(r[4]),
                "not_due": _money(r[5]),
                "d1_30": _money(r[6]),
                "d31_60": _money(r[7]),
                "d61_90": _money(r[8]),
                "d90": _money(r[9]),
            }
            for r in data
        ]
        return self._report("dues", "Dues & ageing", None, None, columns, rows, notes)

    def _gross_profit_lines(self, f: Any, t: Any, notes: list[str]) -> list[tuple[str, str, Any]]:
        """Gross profit only over sale lines whose cost was known when sold, with how much of
        the period's sales that covers; nothing at all when no line had a cost."""
        all_taxable, costed, cost = self.repo.gross_profit(f, t)
        if costed == 0 and cost == 0:
            notes.append(
                "Gross profit isn't shown: no item sold in this period had a known cost price. "
                "Record purchase bills (or set cost prices on products) to see it."
            )
            return []
        coverage = _percent(costed, all_taxable) or "0"
        margin = _percent(costed - cost, costed)
        notes.append(COST_NOTE)
        return [
            ("Gross profit", f"Sales with a known cost ({coverage}% of taxable sales)", costed),
            ("Gross profit", "Cost of those goods", cost),
            (
                "Gross profit",
                f"Gross profit on those sales{f' ({margin}% margin)' if margin else ''}",
                costed - cost,
            ),
        ]

    def summary(self, params: RangeParams) -> ReportOut:
        self._check_range(params)
        f, t = params.date_from, params.date_to
        sales_count, gross, discount, taxable, output_gst, sales_total = self.repo.sales_totals(
            f, t
        )
        cancelled_count, cancelled_total = self.repo.cancelled_sales(f, t)
        payments_count, received = self.repo.payments_total(f, t)
        expense_count, spent, input_gst = self.repo.expenses_total(f, t)
        dues = SaleRepository(self.db, self.ctx.organization.id).totals(SalesSummaryParams())
        today = business_today()
        can_costs = self.ctx.can(Permission.PURCHASES_VIEW)

        lines: list[tuple[str, str, Any]] = [
            ("Sales", f"Gross sales ({int(sales_count)} completed)", gross),
            ("Sales", "Discounts given", -Decimal(discount)),
            ("Sales", "Taxable value", taxable),
            ("Sales", "GST charged", output_gst),
            ("Sales", "Total billed (incl. GST)", sales_total),
            (
                "Sales",
                f"Cancelled sales ({_plural(cancelled_count, 'sale')}, not counted above)",
                cancelled_total,
            ),
        ]
        notes: list[str] = []
        if can_costs:
            bills, _, purchase_gst, purchased, _ = self.repo.purchases_totals(f, t)
            cancelled_bills, cancelled_bills_total = self.repo.cancelled_purchases(f, t)
            paid_count, paid_out = self.repo.supplier_payments_total(f, t)
            payables = PurchaseRepository(self.db, self.ctx.organization.id).totals(
                PurchaseTotalsParams()
            )
            lines += [
                ("Purchases", f"Purchase bills ({_plural(int(bills), 'bill')})", purchased),
                ("Purchases", "of which GST paid (input)", purchase_gst),
                (
                    "Purchases",
                    f"Cancelled bills ({_plural(cancelled_bills, 'bill')}, not counted above)",
                    cancelled_bills_total,
                ),
            ]
            lines += self._gross_profit_lines(f, t, notes)
            lines += [
                ("Cash flow", f"Money received ({_plural(payments_count, 'payment')})", received),
                ("Cash flow", f"Expenses paid ({expense_count})", spent),
                ("Cash flow", f"Paid to suppliers ({_plural(paid_count, 'payment')})", paid_out),
                ("Cash flow", "Net cash flow", received - spent - paid_out),
                ("GST", "GST charged on sales (output)", output_gst),
                ("GST", "GST paid on purchase bills (input)", purchase_gst),
                ("GST", "GST paid on expenses (input, as recorded)", input_gst),
                (
                    "GST",
                    "Net GST (output − input)",
                    Decimal(output_gst) - Decimal(purchase_gst) - input_gst,
                ),
            ]
        else:
            lines += [
                ("Cash flow", f"Money received ({_plural(payments_count, 'payment')})", received),
                ("Cash flow", f"Expenses paid ({expense_count})", spent),
                ("Cash flow", "Net cash flow", received - spent),
                ("GST", "GST charged on sales (output)", output_gst),
                ("GST", "GST paid on expenses (input, as recorded)", input_gst),
                ("GST", "Net GST (output − input)", Decimal(output_gst) - input_gst),
            ]
        lines += [
            ("Dues", f"Customers owe you (as of {today:%d %b %Y})", dues.outstanding),
            ("Dues", f"of which overdue ({_plural(dues.overdue_count, 'sale')})", dues.overdue),
        ]
        if can_costs:
            lines += [
                ("Dues", "You owe suppliers", payables.owed),
                (
                    "Dues",
                    f"of which overdue ({_plural(payables.overdue_count, 'bill')})",
                    payables.overdue,
                ),
            ]
        columns = [_col("section", "Section"), _col("item", "Item"), _col("amount", "Amount", M)]
        rows: list[dict[str, Cell]] = [
            {"section": section, "item": item, "amount": _money(amount)}
            for section, item, amount in lines
        ]
        notes += [
            "Net cash flow is money in minus money out in the period. It is not profit.",
            "Net GST is indicative only; your CA files the actual return.",
        ]
        if can_costs:
            notes.append(
                "Record stock bought for resale as purchase bills, not as expenses, so it isn't "
                "counted twice."
            )
        return self._report(
            "summary", "Business summary", params, None, columns, rows, notes, totals=False
        )
