"""Read-only aggregates across modules for the dashboard.

Every query filters on organization_id explicitly (these are cross-table aggregates, so they
don't go through TenantRepository.scoped()). Amounts are summed in the database.
"""

import uuid
from datetime import date
from decimal import Decimal
from typing import Any, NamedTuple

from sqlalchemy import Date, String, cast, func, select
from sqlalchemy.orm import InstrumentedAttribute, Session

from app.core.config import get_settings
from app.models.customer import Customer
from app.models.expense import Expense
from app.models.payment import Payment
from app.models.purchase import Purchase, PurchaseStatus, SupplierPayment
from app.models.sale import Sale, SaleItem, SaleStatus
from app.models.supplier import Supplier
from app.utils.periods import Bucket


class CountTotal(NamedTuple):
    items: int
    total: Decimal


class DueRow(NamedTuple):
    customer_id: uuid.UUID | None
    name: str | None
    outstanding: Decimal
    overdue: Decimal


class SupplierDueRow(NamedTuple):
    supplier_id: uuid.UUID
    name: str
    owed: Decimal
    overdue: Decimal


class ProductRow(NamedTuple):
    product_id: uuid.UUID | None
    name: str
    unit: str | None
    quantity: Decimal
    revenue: Decimal


class DashboardRepository:
    def __init__(self, db: Session, organization_id: uuid.UUID) -> None:
        self.db = db
        self.organization_id = organization_id

    # ---- period totals ------------------------------------------------------------------

    def sales_total(self, date_from: date, date_to: date) -> CountTotal:
        return self._count_total(
            Sale.total,
            Sale.organization_id == self.organization_id,
            Sale.status == SaleStatus.COMPLETED,
            Sale.sale_date.between(date_from, date_to),
        )

    def payments_total(self, date_from: date, date_to: date) -> CountTotal:
        return self._count_total(
            Payment.amount,
            Payment.organization_id == self.organization_id,
            Payment.voided_at.is_(None),
            Payment.payment_date.between(date_from, date_to),
        )

    def expenses_total(self, date_from: date, date_to: date) -> CountTotal:
        return self._count_total(
            Expense.amount,
            Expense.organization_id == self.organization_id,
            Expense.deleted_at.is_(None),
            Expense.expense_date.between(date_from, date_to),
        )

    def supplier_payments_total(self, date_from: date, date_to: date) -> CountTotal:
        return self._count_total(
            SupplierPayment.amount,
            SupplierPayment.organization_id == self.organization_id,
            SupplierPayment.voided_at.is_(None),
            SupplierPayment.payment_date.between(date_from, date_to),
        )

    # ---- trend series -------------------------------------------------------------------

    def sales_series(self, date_from: date, date_to: date, bucket: Bucket) -> dict[date, Decimal]:
        return self._series(
            Sale.sale_date,
            Sale.total,
            bucket,
            Sale.organization_id == self.organization_id,
            Sale.status == SaleStatus.COMPLETED,
            Sale.sale_date.between(date_from, date_to),
        )

    def payments_series(
        self, date_from: date, date_to: date, bucket: Bucket
    ) -> dict[date, Decimal]:
        return self._series(
            Payment.payment_date,
            Payment.amount,
            bucket,
            Payment.organization_id == self.organization_id,
            Payment.voided_at.is_(None),
            Payment.payment_date.between(date_from, date_to),
        )

    def expenses_series(
        self, date_from: date, date_to: date, bucket: Bucket
    ) -> dict[date, Decimal]:
        return self._series(
            Expense.expense_date,
            Expense.amount,
            bucket,
            Expense.organization_id == self.organization_id,
            Expense.deleted_at.is_(None),
            Expense.expense_date.between(date_from, date_to),
        )

    # ---- rankings -----------------------------------------------------------------------

    def top_dues(self, today: date, limit: int = 5) -> list[DueRow]:
        """Customers owing the most on completed sales (walk-in sales grouped as one row)."""
        owed = Sale.total - Sale.amount_paid
        overdue = func.sum(owed).filter(Sale.due_date.is_not(None), Sale.due_date < today)
        stmt = (
            select(
                Sale.customer_id,
                func.max(Customer.name),
                func.sum(owed),
                func.coalesce(overdue, 0),
            )
            .outerjoin(Customer, Customer.id == Sale.customer_id)
            .where(
                Sale.organization_id == self.organization_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.amount_paid < Sale.total,
            )
            .group_by(Sale.customer_id)
            .order_by(func.sum(owed).desc())
            .limit(limit)
        )
        return [
            DueRow(cid, name, Decimal(outstanding), Decimal(late))
            for cid, name, outstanding, late in self.db.execute(stmt)
        ]

    def top_payables(self, today: date, limit: int = 5) -> list[SupplierDueRow]:
        """Suppliers the business owes the most on completed bills."""
        owed = Purchase.total - Purchase.amount_paid
        overdue = func.sum(owed).filter(Purchase.due_date.is_not(None), Purchase.due_date < today)
        stmt = (
            select(
                Purchase.supplier_id,
                func.max(Supplier.name),
                func.sum(owed),
                func.coalesce(overdue, 0),
            )
            .join(Supplier, Supplier.id == Purchase.supplier_id)
            .where(
                Purchase.organization_id == self.organization_id,
                Purchase.status == PurchaseStatus.COMPLETED,
                Purchase.amount_paid < Purchase.total,
            )
            .group_by(Purchase.supplier_id)
            .order_by(func.sum(owed).desc())
            .limit(limit)
        )
        return [
            SupplierDueRow(sid, name, Decimal(total), Decimal(late))
            for sid, name, total, late in self.db.execute(stmt)
        ]

    def top_products(self, date_from: date, date_to: date, limit: int = 5) -> list[ProductRow]:
        """Best sellers by revenue before GST. Catalogue items group by product (so a renamed
        product stays one row); typed-in items group by their text."""
        key = func.coalesce(cast(SaleItem.product_id, String), func.lower(SaleItem.description))
        revenue = func.sum(SaleItem.taxable_amount)
        stmt = (
            select(
                func.max(cast(SaleItem.product_id, String)),
                func.max(SaleItem.description),
                func.max(SaleItem.unit),
                func.sum(SaleItem.quantity),
                revenue,
            )
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(
                Sale.organization_id == self.organization_id,
                Sale.status == SaleStatus.COMPLETED,
                Sale.sale_date.between(date_from, date_to),
            )
            .group_by(key)
            .order_by(revenue.desc(), func.max(SaleItem.description))
            .limit(limit)
        )
        return [
            ProductRow(uuid.UUID(pid) if pid else None, name, unit, Decimal(qty), Decimal(amount))
            for pid, name, unit, qty, amount in self.db.execute(stmt)
        ]

    # ---- customers ----------------------------------------------------------------------

    def customer_counts(self, date_from: date, date_to: date) -> tuple[int, int]:
        """(active customers, customers added in the period, by the business's calendar)."""
        created_on = cast(
            func.timezone(get_settings().BUSINESS_TIMEZONE, Customer.created_at), Date
        )
        active, new = self.db.execute(
            select(
                func.count().filter(Customer.archived_at.is_(None)),
                func.count().filter(created_on.between(date_from, date_to)),
            ).where(Customer.organization_id == self.organization_id)
        ).one()
        return int(active), int(new)

    # ---- helpers ------------------------------------------------------------------------

    def _count_total(self, amount: InstrumentedAttribute[Decimal], *conditions: Any) -> CountTotal:
        count, total = self.db.execute(
            select(func.count(), func.coalesce(func.sum(amount), 0)).where(*conditions)
        ).one()
        return CountTotal(int(count), Decimal(total))

    def _series(
        self,
        day: InstrumentedAttribute[date],
        amount: InstrumentedAttribute[Decimal],
        bucket: Bucket,
        *conditions: Any,
    ) -> dict[date, Decimal]:
        start = day if bucket == "day" else cast(func.date_trunc("month", day), Date)
        stmt = select(start, func.sum(amount)).where(*conditions).group_by(start)
        return {row_start: Decimal(total) for row_start, total in self.db.execute(stmt)}
