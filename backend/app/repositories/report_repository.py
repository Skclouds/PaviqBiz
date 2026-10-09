"""Grouped aggregates for reports. Every query filters on organization_id explicitly.

Sales reports count COMPLETED sales by sale date; payments exclude voided ones (by payment
date); expenses exclude deleted ones (by expense date); purchases count COMPLETED bills by bill
date and supplier payments exclude voided ones. Rows come back as plain tuples and the service
formats them.
"""

import uuid
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, Date, String, cast, func, select
from sqlalchemy.orm import Session

from app.models.customer import Customer
from app.models.expense import Expense, ExpenseCategory
from app.models.payment import Payment
from app.models.purchase import Purchase, PurchaseItem, PurchaseStatus, SupplierPayment
from app.models.sale import Sale, SaleItem, SaleStatus
from app.models.supplier import Supplier

# Customer/product groupings can be long; reports return at most this many rows (largest first).
MAX_ROWS = 1000


def _bucket(column: Any, unit: str) -> ColumnElement[date]:
    return column if unit == "day" else cast(func.date_trunc("month", column), Date)


class ReportRepository:
    def __init__(self, db: Session, organization_id: uuid.UUID) -> None:
        self.db = db
        self.organization_id = organization_id

    # ---- sales --------------------------------------------------------------------------

    def _sales_conditions(self, date_from: date, date_to: date) -> list[ColumnElement[bool]]:
        return [
            Sale.organization_id == self.organization_id,
            Sale.status == SaleStatus.COMPLETED,
            Sale.sale_date.between(date_from, date_to),
        ]

    @staticmethod
    def _sale_sums() -> list[Any]:
        return [
            func.count(),
            func.coalesce(func.sum(Sale.discount_total), 0),
            func.coalesce(func.sum(Sale.subtotal - Sale.discount_total), 0),
            func.coalesce(func.sum(Sale.tax_total), 0),
            func.coalesce(func.sum(Sale.total), 0),
            func.coalesce(func.sum(Sale.total - Sale.amount_paid), 0),
        ]

    def sales_by_date(self, date_from: date, date_to: date, unit: str) -> list[Any]:
        """(bucket, sales, discount, taxable, gst, total, due) per day or month."""
        key = _bucket(Sale.sale_date, unit)
        stmt = (
            select(key, *self._sale_sums())
            .where(*self._sales_conditions(date_from, date_to))
            .group_by(key)
            .order_by(key)
        )
        return list(self.db.execute(stmt).all())

    def sales_by_customer(self, date_from: date, date_to: date) -> list[Any]:
        """(customer_id, name, sales, discount, taxable, gst, total, due); walk-ins as one row."""
        stmt = (
            select(Sale.customer_id, func.max(Customer.name), *self._sale_sums())
            .outerjoin(Customer, Customer.id == Sale.customer_id)
            .where(*self._sales_conditions(date_from, date_to))
            .group_by(Sale.customer_id)
            .order_by(func.sum(Sale.total).desc())
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    def sales_by_product(self, date_from: date, date_to: date) -> list[Any]:
        """(name, unit, quantity, taxable, gst, total). Catalogue items group by product,
        typed-in items by their text."""
        key = func.coalesce(cast(SaleItem.product_id, String), func.lower(SaleItem.description))
        stmt = (
            select(
                func.max(SaleItem.description),
                func.max(SaleItem.unit),
                func.sum(SaleItem.quantity),
                func.sum(SaleItem.taxable_amount),
                func.sum(SaleItem.tax_amount),
                func.sum(SaleItem.total),
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(*self._sales_conditions(date_from, date_to))
            .group_by(key)
            .order_by(func.sum(SaleItem.taxable_amount).desc(), func.max(SaleItem.description))
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    def sales_by_gst_rate(self, date_from: date, date_to: date) -> list[Any]:
        """(rate, lines, taxable, cgst, sgst, igst, gst, total) per GST rate, from the split
        stored on each line when the sale was saved."""
        stmt = (
            select(
                SaleItem.tax_rate,
                func.count(),
                func.sum(SaleItem.taxable_amount),
                func.sum(SaleItem.cgst_amount),
                func.sum(SaleItem.sgst_amount),
                func.sum(SaleItem.igst_amount),
                func.sum(SaleItem.tax_amount),
                func.sum(SaleItem.total),
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(*self._sales_conditions(date_from, date_to))
            .group_by(SaleItem.tax_rate)
            .order_by(SaleItem.tax_rate)
        )
        return list(self.db.execute(stmt).all())

    # ---- GSTR-1 preparation -------------------------------------------------------------------

    def _gst_sums(self) -> list[Any]:
        return [
            func.sum(SaleItem.taxable_amount),
            func.sum(SaleItem.igst_amount),
            func.sum(SaleItem.cgst_amount),
            func.sum(SaleItem.sgst_amount),
        ]

    def gst_b2b(self, date_from: date, date_to: date) -> list[Any]:
        """Invoice × rate rows for sales to GST-registered buyers (GSTR-1 table 4A):
        (gstin, name, invoice no, date, invoice value, place of supply, rate, taxable, igst,
        cgst, sgst)."""
        gstin = Sale.buyer_snapshot["gstin"].astext
        stmt = (
            select(
                gstin,
                Sale.buyer_snapshot["name"].astext,
                Sale.invoice_number,
                Sale.sale_date,
                Sale.total,
                Sale.place_of_supply,
                SaleItem.tax_rate,
                *self._gst_sums(),
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(*self._sales_conditions(date_from, date_to), gstin.is_not(None))
            .group_by(Sale.id, SaleItem.tax_rate)
            .order_by(Sale.sale_date, Sale.number, SaleItem.tax_rate)
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    def gst_b2c(self, date_from: date, date_to: date) -> list[Any]:
        """Sales to unregistered buyers by place of supply and rate (GSTR-1 table 7, B2CS):
        (place of supply, supply type, rate, taxable, igst, cgst, sgst)."""
        stmt = (
            select(Sale.place_of_supply, Sale.supply_type, SaleItem.tax_rate, *self._gst_sums())
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(
                *self._sales_conditions(date_from, date_to),
                Sale.buyer_snapshot["gstin"].astext.is_(None),
            )
            .group_by(Sale.place_of_supply, Sale.supply_type, SaleItem.tax_rate)
            .order_by(Sale.place_of_supply, SaleItem.tax_rate)
        )
        return list(self.db.execute(stmt).all())

    def gst_hsn(self, date_from: date, date_to: date) -> list[Any]:
        """HSN summary (GSTR-1 table 12, reported separately for B2B and B2C):
        (b2b?, hsn, description, unit, quantity, rate, taxable, igst, cgst, sgst, value)."""
        is_b2b = Sale.buyer_snapshot["gstin"].astext.is_not(None)
        stmt = (
            select(
                is_b2b,
                SaleItem.hsn_code,
                func.max(SaleItem.description),
                SaleItem.unit,
                func.sum(SaleItem.quantity),
                SaleItem.tax_rate,
                *self._gst_sums(),
                func.sum(SaleItem.total),
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(*self._sales_conditions(date_from, date_to))
            .group_by(is_b2b, SaleItem.hsn_code, SaleItem.unit, SaleItem.tax_rate)
            .order_by(is_b2b.desc(), SaleItem.hsn_code.nulls_last(), SaleItem.tax_rate)
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    def sales_totals(self, date_from: date, date_to: date) -> Any:
        """(sales, gross, discount, taxable, gst, total) for completed sales."""
        return self.db.execute(
            select(
                func.count(),
                func.coalesce(func.sum(Sale.subtotal), 0),
                func.coalesce(func.sum(Sale.discount_total), 0),
                func.coalesce(func.sum(Sale.subtotal - Sale.discount_total), 0),
                func.coalesce(func.sum(Sale.tax_total), 0),
                func.coalesce(func.sum(Sale.total), 0),
            ).where(*self._sales_conditions(date_from, date_to))
        ).one()

    def cancelled_sales(self, date_from: date, date_to: date) -> tuple[int, Decimal]:
        count, total = self.db.execute(
            select(func.count(), func.coalesce(func.sum(Sale.total), 0)).where(
                Sale.organization_id == self.organization_id,
                Sale.status == SaleStatus.CANCELLED,
                Sale.sale_date.between(date_from, date_to),
            )
        ).one()
        return int(count), Decimal(total)

    # ---- gross profit (Phase 14) --------------------------------------------------------

    @staticmethod
    def _line_cost() -> ColumnElement[Decimal]:
        # Rounded per line, like every other amount.
        return func.round(SaleItem.quantity * SaleItem.unit_cost, 2)

    def gross_profit(self, date_from: date, date_to: date) -> tuple[Decimal, Decimal, Decimal]:
        """(taxable value of all lines, taxable value of lines with a known cost, their cost)
        for completed sales. Lines without a cost snapshot are left out of profit."""
        known = SaleItem.unit_cost.is_not(None)
        row = self.db.execute(
            select(
                func.coalesce(func.sum(SaleItem.taxable_amount), 0),
                func.coalesce(func.sum(SaleItem.taxable_amount).filter(known), 0),
                func.coalesce(func.sum(self._line_cost()).filter(known), 0),
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(*self._sales_conditions(date_from, date_to))
        ).one()
        return Decimal(row[0]), Decimal(row[1]), Decimal(row[2])

    def profit_by_item(self, date_from: date, date_to: date) -> list[Any]:
        """(name, unit, quantity, sales value, value with known cost, cost) per item."""
        key = func.coalesce(cast(SaleItem.product_id, String), func.lower(SaleItem.description))
        known = SaleItem.unit_cost.is_not(None)
        stmt = (
            select(
                func.max(SaleItem.description),
                func.max(SaleItem.unit),
                func.sum(SaleItem.quantity),
                func.sum(SaleItem.taxable_amount),
                func.coalesce(func.sum(SaleItem.taxable_amount).filter(known), 0),
                func.coalesce(func.sum(self._line_cost()).filter(known), 0),
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(*self._sales_conditions(date_from, date_to))
            .group_by(key)
            .order_by(func.sum(SaleItem.taxable_amount).desc(), func.max(SaleItem.description))
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    # ---- purchases (Phase 14) -----------------------------------------------------------

    def _purchase_conditions(self, date_from: date, date_to: date) -> list[ColumnElement[bool]]:
        return [
            Purchase.organization_id == self.organization_id,
            Purchase.status == PurchaseStatus.COMPLETED,
            Purchase.bill_date.between(date_from, date_to),
        ]

    @staticmethod
    def _purchase_sums() -> list[Any]:
        return [
            func.count(),
            func.coalesce(func.sum(Purchase.subtotal - Purchase.discount_total), 0),
            func.coalesce(func.sum(Purchase.tax_total), 0),
            func.coalesce(func.sum(Purchase.total), 0),
            func.coalesce(func.sum(Purchase.total - Purchase.amount_paid), 0),
        ]

    def purchases_by_date(self, date_from: date, date_to: date, unit: str) -> list[Any]:
        """(bucket, bills, taxable, gst, total, owed)."""
        key = _bucket(Purchase.bill_date, unit)
        stmt = (
            select(key, *self._purchase_sums())
            .where(*self._purchase_conditions(date_from, date_to))
            .group_by(key)
            .order_by(key)
        )
        return list(self.db.execute(stmt).all())

    def purchases_by_supplier(self, date_from: date, date_to: date) -> list[Any]:
        """(name, gstin, bills, taxable, gst, total, owed)."""
        stmt = (
            select(func.max(Supplier.name), func.max(Supplier.gstin), *self._purchase_sums())
            .join(Supplier, Supplier.id == Purchase.supplier_id)
            .where(*self._purchase_conditions(date_from, date_to))
            .group_by(Purchase.supplier_id)
            .order_by(func.sum(Purchase.total).desc())
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    def purchases_by_item(self, date_from: date, date_to: date) -> list[Any]:
        """(name, unit, quantity, taxable, gst, total)."""
        key = func.coalesce(
            cast(PurchaseItem.product_id, String), func.lower(PurchaseItem.description)
        )
        stmt = (
            select(
                func.max(PurchaseItem.description),
                func.max(PurchaseItem.unit),
                func.sum(PurchaseItem.quantity),
                func.sum(PurchaseItem.taxable_amount),
                func.sum(PurchaseItem.tax_amount),
                func.sum(PurchaseItem.total),
            )
            .join(Purchase, Purchase.id == PurchaseItem.purchase_id)
            .where(*self._purchase_conditions(date_from, date_to))
            .group_by(key)
            .order_by(
                func.sum(PurchaseItem.taxable_amount).desc(), func.max(PurchaseItem.description)
            )
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    def purchases_by_gst_rate(self, date_from: date, date_to: date) -> list[Any]:
        """(rate, lines, taxable, cgst, sgst, igst, gst, total): input GST by rate."""
        stmt = (
            select(
                PurchaseItem.tax_rate,
                func.count(),
                func.sum(PurchaseItem.taxable_amount),
                func.sum(PurchaseItem.cgst_amount),
                func.sum(PurchaseItem.sgst_amount),
                func.sum(PurchaseItem.igst_amount),
                func.sum(PurchaseItem.tax_amount),
                func.sum(PurchaseItem.total),
            )
            .join(Purchase, Purchase.id == PurchaseItem.purchase_id)
            .where(*self._purchase_conditions(date_from, date_to))
            .group_by(PurchaseItem.tax_rate)
            .order_by(PurchaseItem.tax_rate)
        )
        return list(self.db.execute(stmt).all())

    def purchase_bills_gst(self, date_from: date, date_to: date) -> list[Any]:
        """Bill x rate rows from GST-registered suppliers (to match against GSTR-2B):
        (gstin, supplier, bill no, P-number, date, rate, taxable, igst, cgst, sgst)."""
        stmt = (
            select(
                Purchase.supplier_gstin,
                func.max(Supplier.name),
                Purchase.bill_number,
                Purchase.number,
                Purchase.bill_date,
                PurchaseItem.tax_rate,
                func.sum(PurchaseItem.taxable_amount),
                func.sum(PurchaseItem.igst_amount),
                func.sum(PurchaseItem.cgst_amount),
                func.sum(PurchaseItem.sgst_amount),
            )
            .join(Purchase, Purchase.id == PurchaseItem.purchase_id)
            .join(Supplier, Supplier.id == Purchase.supplier_id)
            .where(
                *self._purchase_conditions(date_from, date_to),
                Purchase.supplier_gstin.is_not(None),
            )
            .group_by(Purchase.id, PurchaseItem.tax_rate)
            .order_by(Purchase.bill_date, Purchase.number, PurchaseItem.tax_rate)
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    def purchases_totals(self, date_from: date, date_to: date) -> Any:
        """(bills, taxable, gst, total, owed) for completed bills."""
        return self.db.execute(
            select(*self._purchase_sums()).where(*self._purchase_conditions(date_from, date_to))
        ).one()

    def cancelled_purchases(self, date_from: date, date_to: date) -> tuple[int, Decimal]:
        count, total = self.db.execute(
            select(func.count(), func.coalesce(func.sum(Purchase.total), 0)).where(
                Purchase.organization_id == self.organization_id,
                Purchase.status == PurchaseStatus.CANCELLED,
                Purchase.bill_date.between(date_from, date_to),
            )
        ).one()
        return int(count), Decimal(total)

    def supplier_payments_total(self, date_from: date, date_to: date) -> tuple[int, Decimal]:
        count, total = self.db.execute(
            select(func.count(), func.coalesce(func.sum(SupplierPayment.amount), 0)).where(
                SupplierPayment.organization_id == self.organization_id,
                SupplierPayment.voided_at.is_(None),
                SupplierPayment.payment_date.between(date_from, date_to),
            )
        ).one()
        return int(count), Decimal(total)

    def payables_aging(self, today: date) -> list[Any]:
        """(name, phone, bills, owed, not_due, 1-30, 31-60, 61-90, 90+) per supplier, for
        completed bills not fully paid. Days late = today - due date."""
        owed = Purchase.total - Purchase.amount_paid
        late = today - Purchase.due_date
        has_due = Purchase.due_date.is_not(None)

        def owed_where(*conditions: ColumnElement[bool]) -> ColumnElement[Decimal]:
            return func.coalesce(func.sum(owed).filter(*conditions), 0)

        stmt = (
            select(
                func.max(Supplier.name),
                func.max(Supplier.phone),
                func.count(),
                func.sum(owed),
                owed_where(Purchase.due_date.is_(None) | (Purchase.due_date >= today)),
                owed_where(has_due, late.between(1, 30)),
                owed_where(has_due, late.between(31, 60)),
                owed_where(has_due, late.between(61, 90)),
                owed_where(has_due, late > 90),
            )
            .join(Supplier, Supplier.id == Purchase.supplier_id)
            .where(
                Purchase.organization_id == self.organization_id,
                Purchase.status == PurchaseStatus.COMPLETED,
                Purchase.amount_paid < Purchase.total,
            )
            .group_by(Purchase.supplier_id)
            .order_by(func.sum(owed).desc())
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())

    # ---- payments -----------------------------------------------------------------------

    def payments_grouped(self, date_from: date, date_to: date, group_by: str) -> list[Any]:
        """(key, label, count, amount). key/label depend on group_by."""
        conditions = [
            Payment.organization_id == self.organization_id,
            Payment.voided_at.is_(None),
            Payment.payment_date.between(date_from, date_to),
        ]
        amount = func.sum(Payment.amount)
        stmt: Any  # column types differ per grouping
        if group_by in ("day", "month"):
            key = _bucket(Payment.payment_date, group_by)
            stmt = select(key, key, func.count(), amount).group_by(key).order_by(key)
        elif group_by == "method":
            stmt = (
                select(Payment.method, Payment.method, func.count(), amount)
                .group_by(Payment.method)
                .order_by(amount.desc())
            )
        else:  # customer
            stmt = (
                select(Payment.customer_id, func.max(Customer.name), func.count(), amount)
                .outerjoin(Customer, Customer.id == Payment.customer_id)
                .group_by(Payment.customer_id)
                .order_by(amount.desc())
                .limit(MAX_ROWS + 1)
            )
        return list(self.db.execute(stmt.where(*conditions)).all())

    def payments_total(self, date_from: date, date_to: date) -> tuple[int, Decimal]:
        count, total = self.db.execute(
            select(func.count(), func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.organization_id == self.organization_id,
                Payment.voided_at.is_(None),
                Payment.payment_date.between(date_from, date_to),
            )
        ).one()
        return int(count), Decimal(total)

    # ---- expenses -----------------------------------------------------------------------

    def expenses_grouped(self, date_from: date, date_to: date, group_by: str) -> list[Any]:
        """(key, label, count, amount, gst)."""
        conditions = [
            Expense.organization_id == self.organization_id,
            Expense.deleted_at.is_(None),
            Expense.expense_date.between(date_from, date_to),
        ]
        sums = (func.count(), func.sum(Expense.amount), func.sum(Expense.gst_amount))
        stmt: Any  # column types differ per grouping
        if group_by in ("day", "month"):
            key = _bucket(Expense.expense_date, group_by)
            stmt = select(key, key, *sums).group_by(key).order_by(key)
        elif group_by == "method":
            stmt = (
                select(Expense.payment_method, Expense.payment_method, *sums)
                .group_by(Expense.payment_method)
                .order_by(func.sum(Expense.amount).desc())
            )
        else:  # category
            stmt = (
                select(ExpenseCategory.id, ExpenseCategory.name, *sums)
                .join(ExpenseCategory, ExpenseCategory.id == Expense.category_id)
                .group_by(ExpenseCategory.id, ExpenseCategory.name)
                .order_by(func.sum(Expense.amount).desc(), ExpenseCategory.name)
            )
        return list(self.db.execute(stmt.where(*conditions)).all())

    def expenses_total(self, date_from: date, date_to: date) -> tuple[int, Decimal, Decimal]:
        count, total, gst = self.db.execute(
            select(
                func.count(),
                func.coalesce(func.sum(Expense.amount), 0),
                func.coalesce(func.sum(Expense.gst_amount), 0),
            ).where(
                Expense.organization_id == self.organization_id,
                Expense.deleted_at.is_(None),
                Expense.expense_date.between(date_from, date_to),
            )
        ).one()
        return int(count), Decimal(total), Decimal(gst)

    # ---- dues ---------------------------------------------------------------------------

    def dues_aging(self, today: date) -> list[Any]:
        """(customer_id, name, phone, sales, outstanding, not_due, 1-30, 31-60, 61-90, 90+)
        for completed sales with money owed. Days late = today - due date."""
        owed = Sale.total - Sale.amount_paid
        late = today - Sale.due_date  # whole days (date - date is an integer in PostgreSQL)

        def owed_where(*conditions: ColumnElement[bool]) -> ColumnElement[Decimal]:
            return func.coalesce(func.sum(owed).filter(*conditions), 0)

        has_due = Sale.due_date.is_not(None)
        stmt = (
            select(
                Sale.customer_id,
                func.max(Customer.name),
                func.max(Customer.phone),
                func.count(),
                func.sum(owed),
                func.coalesce(
                    func.sum(owed).filter(Sale.due_date.is_(None) | (Sale.due_date >= today)), 0
                ),
                owed_where(has_due, late.between(1, 30)),
                owed_where(has_due, late.between(31, 60)),
                owed_where(has_due, late.between(61, 90)),
                owed_where(has_due, late > 90),
            )
            .outerjoin(Customer, Customer.id == Sale.customer_id)
            .where(
                Sale.organization_id == self.organization_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.amount_paid < Sale.total,
            )
            .group_by(Sale.customer_id)
            .order_by(func.sum(owed).desc())
            .limit(MAX_ROWS + 1)
        )
        return list(self.db.execute(stmt).all())
