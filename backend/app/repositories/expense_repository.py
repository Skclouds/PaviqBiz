import uuid
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, Select, func, or_, select

from app.models.expense import Expense, ExpenseCategory
from app.models.payment import PaymentMethod
from app.repositories.base import TenantRepository, escape_like
from app.schemas.expense import ExpenseListParams, ExpenseSummaryParams

_SORTS: dict[str, tuple[ColumnElement[Any], ...]] = {
    "-expense_date": (Expense.expense_date.desc(), Expense.created_at.desc()),
    "expense_date": (Expense.expense_date.asc(), Expense.created_at.asc()),
    "-amount": (Expense.amount.desc(), Expense.created_at.desc()),
    "amount": (Expense.amount.asc(), Expense.created_at.asc()),
}


class ExpenseCategoryRepository(TenantRepository[ExpenseCategory]):
    model = ExpenseCategory

    def list(self, *, include_archived: bool = False) -> list[ExpenseCategory]:
        stmt = self.scoped()
        if not include_archived:
            stmt = stmt.where(ExpenseCategory.archived_at.is_(None))
        return list(self.db.scalars(stmt.order_by(func.lower(ExpenseCategory.name))))

    def find_active_by_name(
        self, name: str, *, exclude_id: uuid.UUID | None = None
    ) -> ExpenseCategory | None:
        stmt = self.scoped().where(
            func.lower(ExpenseCategory.name) == name.lower(),
            ExpenseCategory.archived_at.is_(None),
        )
        if exclude_id is not None:
            stmt = stmt.where(ExpenseCategory.id != exclude_id)
        return self.db.scalar(stmt)


class ExpenseRepository(TenantRepository[Expense]):
    """`visible_to` restricts every query to one user's own expenses (used for STAFF)."""

    model = Expense

    def __init__(self, *args: Any, visible_to: uuid.UUID | None = None, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.visible_to = visible_to

    def scoped(self) -> Select[Expense]:
        stmt = super().scoped().where(Expense.deleted_at.is_(None))
        if self.visible_to is not None:
            stmt = stmt.where(Expense.created_by_id == self.visible_to)
        return stmt

    def search(self, params: ExpenseListParams) -> tuple[list[Expense], int]:
        stmt = self.scoped().where(*self._conditions(params))
        if params.payment_method:
            stmt = stmt.where(Expense.payment_method == params.payment_method)
        if params.q:
            pattern = f"%{escape_like(params.q)}%"
            conditions: list[ColumnElement[bool]] = [
                Expense.payee.ilike(pattern, escape="\\"),
                Expense.notes.ilike(pattern, escape="\\"),
                Expense.reference.ilike(pattern, escape="\\"),
            ]
            stmt = stmt.where(or_(*conditions))
        stmt = stmt.order_by(*_SORTS[params.sort])
        return self.paginate(stmt, page=params.page, page_size=params.page_size)

    def totals_by_category(
        self, params: ExpenseSummaryParams
    ) -> list[tuple[uuid.UUID, str, int, Decimal, Decimal]]:
        """(category_id, name, count, total, gst) per category, largest total first."""
        base = self.scoped().where(*self._conditions(params)).subquery()
        stmt = (
            select(
                ExpenseCategory.id,
                ExpenseCategory.name,
                func.count(),
                func.sum(base.c.amount),
                func.sum(base.c.gst_amount),
            )
            .join(ExpenseCategory, ExpenseCategory.id == base.c.category_id)
            .group_by(ExpenseCategory.id, ExpenseCategory.name)
            .order_by(func.sum(base.c.amount).desc(), ExpenseCategory.name)
        )
        return [
            (cat_id, name, int(count), Decimal(total), Decimal(gst))
            for cat_id, name, count, total, gst in self.db.execute(stmt)
        ]

    def totals_by_method(
        self, params: ExpenseSummaryParams
    ) -> list[tuple[PaymentMethod, int, Decimal]]:
        base = self.scoped().where(*self._conditions(params)).subquery()
        stmt = (
            select(base.c.payment_method, func.count(), func.sum(base.c.amount))
            .group_by(base.c.payment_method)
            .order_by(func.sum(base.c.amount).desc())
        )
        return [
            (PaymentMethod(method), int(count), Decimal(total))
            for method, count, total in self.db.execute(stmt)
        ]

    @staticmethod
    def _conditions(params: ExpenseListParams | ExpenseSummaryParams) -> list[ColumnElement[bool]]:
        conditions: list[ColumnElement[bool]] = []
        if params.category_id:
            conditions.append(Expense.category_id == params.category_id)
        if params.date_from:
            conditions.append(Expense.expense_date >= params.date_from)
        if params.date_to:
            conditions.append(Expense.expense_date <= params.date_to)
        return conditions
