import uuid
from datetime import date
from decimal import Decimal
from typing import Any, NamedTuple

from sqlalchemy import ColumnElement, Select, String, case, cast, func, or_, select
from sqlalchemy.orm import selectinload

from app.models.organization import Organization
from app.models.purchase import Purchase, PurchaseStatus, SupplierPayment
from app.models.supplier import Supplier
from app.repositories.base import TenantRepository, escape_like
from app.schemas.purchase import PurchaseListParams, PurchaseTotalsParams
from app.utils.money import business_today

_SORTS: dict[str, tuple[ColumnElement[Any], ...]] = {
    "-bill_date": (Purchase.bill_date.desc(), Purchase.number.desc()),
    "bill_date": (Purchase.bill_date.asc(), Purchase.number.asc()),
    "-total": (Purchase.total.desc(), Purchase.number.desc()),
    "total": (Purchase.total.asc(), Purchase.number.asc()),
}


class TotalsRow(NamedTuple):
    bill_count: int
    total: Decimal
    tax: Decimal
    paid: Decimal
    owed: Decimal
    overdue: Decimal
    overdue_count: int


def _overdue_condition() -> ColumnElement[bool]:
    return (
        (Purchase.status == PurchaseStatus.COMPLETED)
        & Purchase.due_date.is_not(None)
        & (Purchase.due_date < business_today())
        & (Purchase.amount_paid < Purchase.total)
    )


class PurchaseRepository(TenantRepository[Purchase]):
    model = Purchase

    def get_with_payments(self, purchase_id: uuid.UUID) -> Purchase | None:
        return self.db.scalar(
            self.scoped().where(Purchase.id == purchase_id).options(selectinload(Purchase.payments))
        )

    def get_for_update(self, purchase_id: uuid.UUID) -> Purchase | None:
        """Locks the bill row until commit, so concurrent payments can't overpay it."""
        return self.db.scalar(
            self.scoped()
            .where(Purchase.id == purchase_id)
            .options(selectinload(Purchase.payments))
            .with_for_update(of=Purchase)
        )

    def find_completed_by_bill_number(
        self, supplier_id: uuid.UUID, bill_number: str, *, exclude_id: uuid.UUID | None = None
    ) -> Purchase | None:
        stmt = self.scoped().where(
            Purchase.supplier_id == supplier_id,
            func.lower(Purchase.bill_number) == bill_number.lower(),
            Purchase.status == PurchaseStatus.COMPLETED,
        )
        if exclude_id is not None:
            stmt = stmt.where(Purchase.id != exclude_id)
        return self.db.scalar(stmt)

    def search(self, params: PurchaseListParams) -> tuple[list[Purchase], int]:
        stmt = self._filtered(
            self.scoped(),
            supplier_id=params.supplier_id,
            date_from=params.date_from,
            date_to=params.date_to,
        )
        if params.status == "completed":
            stmt = stmt.where(Purchase.status == PurchaseStatus.COMPLETED)
        elif params.status == "cancelled":
            stmt = stmt.where(Purchase.status == PurchaseStatus.CANCELLED)

        if params.payment == "unpaid":
            stmt = stmt.where(Purchase.amount_paid <= 0, Purchase.total > 0)
        elif params.payment == "partial":
            stmt = stmt.where(Purchase.amount_paid > 0, Purchase.amount_paid < Purchase.total)
        elif params.payment == "paid":
            stmt = stmt.where(Purchase.amount_paid >= Purchase.total)
        elif params.payment == "due":
            stmt = stmt.where(Purchase.amount_paid < Purchase.total)
        elif params.payment == "overdue":
            stmt = stmt.where(_overdue_condition())

        if params.q:
            stmt = stmt.join(Supplier, Supplier.id == Purchase.supplier_id)
            conditions: list[ColumnElement[bool]] = [
                Supplier.name.ilike(f"%{escape_like(params.q)}%", escape="\\"),
                func.lower(Purchase.bill_number) == params.q.lower(),
            ]
            digits = params.q.upper().removeprefix("P").lstrip("-").lstrip("0")
            if digits.isdigit():
                conditions.append(cast(Purchase.number, String) == digits)
            stmt = stmt.where(or_(*conditions))

        stmt = stmt.order_by(*_SORTS[params.sort])
        return self.paginate(stmt, page=params.page, page_size=params.page_size)

    def totals(self, params: PurchaseTotalsParams) -> TotalsRow:
        overdue = _overdue_condition()
        stmt = select(
            func.count(),
            func.coalesce(func.sum(Purchase.total), 0),
            func.coalesce(func.sum(Purchase.tax_total), 0),
            func.coalesce(func.sum(Purchase.amount_paid), 0),
            func.coalesce(func.sum(func.greatest(Purchase.total - Purchase.amount_paid, 0)), 0),
            func.coalesce(
                func.sum(case((overdue, Purchase.total - Purchase.amount_paid), else_=0)), 0
            ),
            func.count().filter(overdue),
        ).where(
            Purchase.organization_id == self.organization_id,
            Purchase.status == PurchaseStatus.COMPLETED,
        )
        stmt = self._filtered(
            stmt,
            supplier_id=params.supplier_id,
            date_from=params.date_from,
            date_to=params.date_to,
        )
        row = self.db.execute(stmt).one()
        return TotalsRow(
            int(row[0]),
            Decimal(row[1]),
            Decimal(row[2]),
            Decimal(row[3]),
            Decimal(row[4]),
            Decimal(row[5]),
            int(row[6]),
        )

    def next_number(self) -> int:
        """Locks this organization's row so two simultaneous bills can't get the same number."""
        self.db.execute(
            select(Organization.id).where(Organization.id == self.organization_id).with_for_update()
        )
        current = self.db.scalar(
            select(func.max(Purchase.number)).where(
                Purchase.organization_id == self.organization_id
            )
        )
        return (current or 0) + 1

    # ---- supplier payments --------------------------------------------------------------

    def get_payment(self, payment_id: uuid.UUID) -> SupplierPayment | None:
        return self.db.scalar(
            select(SupplierPayment).where(
                SupplierPayment.organization_id == self.organization_id,
                SupplierPayment.id == payment_id,
            )
        )

    def active_paid(self, purchase_id: uuid.UUID) -> Decimal:
        total = self.db.scalar(
            select(func.coalesce(func.sum(SupplierPayment.amount), 0)).where(
                SupplierPayment.organization_id == self.organization_id,
                SupplierPayment.purchase_id == purchase_id,
                SupplierPayment.voided_at.is_(None),
            )
        )
        return Decimal(total or 0)

    def supplier_payments(
        self, supplier_id: uuid.UUID, *, page: int, page_size: int
    ) -> tuple[list[SupplierPayment], int]:
        stmt = (
            select(SupplierPayment)
            .where(
                SupplierPayment.organization_id == self.organization_id,
                SupplierPayment.supplier_id == supplier_id,
            )
            .order_by(SupplierPayment.payment_date.desc(), SupplierPayment.created_at.desc())
        )
        total = self.db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
        items = self.db.scalars(stmt.offset((page - 1) * page_size).limit(page_size))
        return list(items), total or 0

    @staticmethod
    def _filtered[S: Select[Any]](
        stmt: S,
        *,
        supplier_id: uuid.UUID | None,
        date_from: date | None,
        date_to: date | None,
    ) -> S:
        if supplier_id:
            stmt = stmt.where(Purchase.supplier_id == supplier_id)
        if date_from:
            stmt = stmt.where(Purchase.bill_date >= date_from)
        if date_to:
            stmt = stmt.where(Purchase.bill_date <= date_to)
        return stmt
