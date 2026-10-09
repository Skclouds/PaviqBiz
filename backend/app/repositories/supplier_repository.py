import uuid
from collections.abc import Iterable
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, Select, func, or_, select

from app.models.purchase import Purchase, PurchaseStatus
from app.models.supplier import Supplier
from app.repositories.base import TenantRepository, escape_like
from app.schemas.supplier import SupplierListParams
from app.utils.money import business_today
from app.utils.phone import phone_search_digits


class SupplierRepository(TenantRepository[Supplier]):
    model = Supplier

    def _owed_subquery(self) -> Any:
        """supplier_id → still owed on completed bills."""
        return (
            select(
                Purchase.supplier_id.label("supplier_id"),
                func.sum(Purchase.total - Purchase.amount_paid).label("owed"),
            )
            .where(
                Purchase.organization_id == self.organization_id,
                Purchase.status == PurchaseStatus.COMPLETED,
                Purchase.amount_paid < Purchase.total,
            )
            .group_by(Purchase.supplier_id)
            .subquery()
        )

    def search(self, params: SupplierListParams) -> tuple[list[Supplier], int]:
        owed = self._owed_subquery()
        stmt: Select[Any] = self.scoped().outerjoin(owed, owed.c.supplier_id == Supplier.id)
        if params.status == "active":
            stmt = stmt.where(Supplier.archived_at.is_(None))
        elif params.status == "archived":
            stmt = stmt.where(Supplier.archived_at.is_not(None))
        if params.owing:
            stmt = stmt.where(owed.c.owed > 0)
        if params.q:
            pattern = f"%{escape_like(params.q)}%"
            conditions: list[ColumnElement[bool]] = [
                Supplier.name.ilike(pattern, escape="\\"),
                Supplier.email.ilike(pattern, escape="\\"),
                Supplier.gstin.ilike(pattern, escape="\\"),
            ]
            if digits := phone_search_digits(params.q):
                conditions.append(Supplier.phone.contains(digits, autoescape=True))
            stmt = stmt.where(or_(*conditions))
        order = {
            "name": (func.lower(Supplier.name).asc(), Supplier.id),
            "-name": (func.lower(Supplier.name).desc(), Supplier.id),
            "-created_at": (Supplier.created_at.desc(), Supplier.id),
            "-balance": (
                func.coalesce(owed.c.owed, 0).desc(),
                func.lower(Supplier.name),
                Supplier.id,
            ),
        }[params.sort]
        return self.paginate(stmt.order_by(*order), page=params.page, page_size=params.page_size)

    def balances(self, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Decimal]:
        wanted = set(ids)
        if not wanted:
            return {}
        rows = self.db.execute(
            select(Purchase.supplier_id, func.sum(Purchase.total - Purchase.amount_paid))
            .where(
                Purchase.organization_id == self.organization_id,
                Purchase.status == PurchaseStatus.COMPLETED,
                Purchase.amount_paid < Purchase.total,
                Purchase.supplier_id.in_(wanted),
            )
            .group_by(Purchase.supplier_id)
        ).all()
        return {supplier_id: Decimal(owed) for supplier_id, owed in rows}

    def totals(self, supplier_id: uuid.UUID) -> tuple[int, Decimal, Decimal, Decimal, Decimal]:
        """(bills, purchased, paid, owed, overdue) over completed bills."""
        owed = func.greatest(Purchase.total - Purchase.amount_paid, 0)
        overdue = (
            Purchase.due_date.is_not(None)
            & (Purchase.due_date < business_today())
            & (Purchase.amount_paid < Purchase.total)
        )
        row = self.db.execute(
            select(
                func.count(),
                func.coalesce(func.sum(Purchase.total), 0),
                func.coalesce(func.sum(Purchase.amount_paid), 0),
                func.coalesce(func.sum(owed), 0),
                func.coalesce(func.sum(owed).filter(overdue), 0),
            ).where(
                Purchase.organization_id == self.organization_id,
                Purchase.supplier_id == supplier_id,
                Purchase.status == PurchaseStatus.COMPLETED,
            )
        ).one()
        return int(row[0]), Decimal(row[1]), Decimal(row[2]), Decimal(row[3]), Decimal(row[4])

    def find_active_by_gstin(
        self, gstin: str, *, exclude_id: uuid.UUID | None = None
    ) -> Supplier | None:
        stmt = self.scoped().where(Supplier.gstin == gstin, Supplier.archived_at.is_(None))
        if exclude_id is not None:
            stmt = stmt.where(Supplier.id != exclude_id)
        return self.db.scalar(stmt)
