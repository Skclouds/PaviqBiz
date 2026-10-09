import uuid
from datetime import date
from decimal import Decimal
from typing import Any, NamedTuple

from sqlalchemy import ColumnElement, Select, String, case, cast, func, or_, select
from sqlalchemy.orm import selectinload

from app.models.customer import Customer
from app.models.organization import Organization
from app.models.sale import Sale, SaleStatus
from app.repositories.base import TenantRepository, escape_like
from app.schemas.sale import SaleListParams, SalesSummaryParams
from app.utils.money import business_today

_SORTS: dict[str, tuple[ColumnElement[Any], ...]] = {
    "-sale_date": (Sale.sale_date.desc(), Sale.number.desc()),
    "sale_date": (Sale.sale_date.asc(), Sale.number.asc()),
    "-total": (Sale.total.desc(), Sale.number.desc()),
    "total": (Sale.total.asc(), Sale.number.asc()),
}


class TotalsRow(NamedTuple):
    sale_count: int
    total: Decimal
    tax: Decimal
    paid: Decimal
    outstanding: Decimal
    overdue: Decimal
    overdue_count: int


def _overdue_condition() -> ColumnElement[bool]:
    """Completed, past its due date (in the business timezone), with money still owed."""
    return (
        (Sale.status == SaleStatus.COMPLETED)
        & Sale.due_date.is_not(None)
        & (Sale.due_date < business_today())
        & (Sale.amount_paid < Sale.total)
    )


class SaleRepository(TenantRepository[Sale]):
    model = Sale

    def get_with_payments(self, sale_id: uuid.UUID) -> Sale | None:
        return self.db.scalar(
            self.scoped().where(Sale.id == sale_id).options(selectinload(Sale.payments))
        )

    def get_for_update(self, sale_id: uuid.UUID) -> Sale | None:
        """Locks the sale row until commit, so concurrent payments can't overpay it.
        (OF sales: the joined-eager customer is an outer join and can't be locked.)"""
        return self.db.scalar(self.scoped().where(Sale.id == sale_id).with_for_update(of=Sale))

    def search(self, params: SaleListParams) -> tuple[list[Sale], int]:
        stmt = self._filtered(
            self.scoped(),
            customer_id=params.customer_id,
            date_from=params.date_from,
            date_to=params.date_to,
        )
        if params.status == "completed":
            stmt = stmt.where(Sale.status == SaleStatus.COMPLETED)
        elif params.status == "cancelled":
            stmt = stmt.where(Sale.status == SaleStatus.CANCELLED)

        if params.payment == "unpaid":
            stmt = stmt.where(Sale.amount_paid <= 0, Sale.total > 0)
        elif params.payment == "partial":
            stmt = stmt.where(Sale.amount_paid > 0, Sale.amount_paid < Sale.total)
        elif params.payment == "paid":
            stmt = stmt.where(Sale.amount_paid >= Sale.total)
        elif params.payment == "due":
            stmt = stmt.where(Sale.amount_paid < Sale.total)
        elif params.payment == "overdue":
            stmt = stmt.where(_overdue_condition())

        if params.q:
            stmt = stmt.outerjoin(Customer, Customer.id == Sale.customer_id)
            conditions: list[ColumnElement[bool]] = [
                Customer.name.ilike(f"%{escape_like(params.q)}%", escape="\\"),
                # The full invoice number, whatever its prefix (e.g. "INV-0012").
                func.lower(Sale.invoice_number) == params.q.lower(),
            ]
            # "S-0012", "s12", "12" all find sale number 12.
            digits = params.q.upper().removeprefix("S").lstrip("-").lstrip("0")
            if digits.isdigit():
                conditions.append(cast(Sale.number, String) == digits)
            stmt = stmt.where(or_(*conditions))

        stmt = stmt.order_by(*_SORTS[params.sort])
        return self.paginate(stmt, page=params.page, page_size=params.page_size)

    def totals(self, params: SalesSummaryParams) -> TotalsRow:
        """Aggregates over completed sales."""
        overdue = _overdue_condition()
        stmt = select(
            func.count(),
            func.coalesce(func.sum(Sale.total), 0),
            func.coalesce(func.sum(Sale.tax_total), 0),
            func.coalesce(func.sum(Sale.amount_paid), 0),
            func.coalesce(func.sum(func.greatest(Sale.total - Sale.amount_paid, 0)), 0),
            func.coalesce(func.sum(case((overdue, Sale.total - Sale.amount_paid), else_=0)), 0),
            func.count().filter(overdue),
        ).where(
            Sale.organization_id == self.organization_id,
            Sale.status == SaleStatus.COMPLETED,
        )
        stmt = self._filtered(
            stmt,
            customer_id=params.customer_id,
            date_from=params.date_from,
            date_to=params.date_to,
        )
        count, total, tax, paid, outstanding, overdue_amount, overdue_count = self.db.execute(
            stmt
        ).one()
        return TotalsRow(
            int(count),
            Decimal(total),
            Decimal(tax),
            Decimal(paid),
            Decimal(outstanding),
            Decimal(overdue_amount),
            int(overdue_count),
        )

    def next_number(self) -> int:
        """Locks this organization's row so two simultaneous sales can't get the same number."""
        self.db.execute(
            select(Organization.id).where(Organization.id == self.organization_id).with_for_update()
        )
        current = self.db.scalar(
            select(func.max(Sale.number)).where(Sale.organization_id == self.organization_id)
        )
        return (current or 0) + 1

    @staticmethod
    def _filtered[S: Select[Any]](
        stmt: S,
        *,
        customer_id: uuid.UUID | None,
        date_from: date | None,
        date_to: date | None,
    ) -> S:
        if customer_id:
            stmt = stmt.where(Sale.customer_id == customer_id)
        if date_from:
            stmt = stmt.where(Sale.sale_date >= date_from)
        if date_to:
            stmt = stmt.where(Sale.sale_date <= date_to)
        return stmt
