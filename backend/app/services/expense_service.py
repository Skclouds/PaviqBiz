"""Expenses and expense categories."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, FieldValidationError, NotFoundError
from app.core.permissions import Permission
from app.models.expense import DEFAULT_EXPENSE_CATEGORIES, Expense, ExpenseCategory
from app.repositories.expense_repository import ExpenseCategoryRepository, ExpenseRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.expense import (
    CategoryTotal,
    ExpenseCreate,
    ExpenseListParams,
    ExpenseOut,
    ExpenseSummary,
    ExpenseSummaryParams,
    ExpenseUpdate,
)
from app.schemas.payment import MethodTotal
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.utils.money import business_today

_REQUIRED = {"expense_date", "category_id", "amount", "gst_amount", "payment_method"}


def seed_default_categories(db: Session, organization_id: uuid.UUID) -> None:
    """Gives a new business a useful starting set of categories (caller commits)."""
    repo = ExpenseCategoryRepository(db, organization_id)
    for name in DEFAULT_EXPENSE_CATEGORIES:
        repo.add(name=name)


class ExpenseService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        org_id = ctx.organization.id
        # Staff only ever see (and summarise) the expenses they entered themselves.
        visible_to = None if ctx.can(Permission.EXPENSES_VIEW_ALL) else ctx.user.id
        self.expenses = ExpenseRepository(db, org_id, visible_to=visible_to)
        self.categories = ExpenseCategoryRepository(db, org_id)

    # ---- expenses -----------------------------------------------------------------------

    def search(self, params: ExpenseListParams) -> PaginatedResponse[ExpenseOut]:
        items, total = self.expenses.search(params)
        return PaginatedResponse(
            data=[ExpenseOut.model_validate(e) for e in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def summary(self, params: ExpenseSummaryParams) -> ExpenseSummary:
        by_category = self.expenses.totals_by_category(params)
        return ExpenseSummary(
            count=sum(row[2] for row in by_category),
            total=sum((row[3] for row in by_category), Decimal("0.00")),
            gst_total=sum((row[4] for row in by_category), Decimal("0.00")),
            by_category=[
                CategoryTotal(category_id=cid, name=name, count=count, total=total)
                for cid, name, count, total, _ in by_category
            ],
            by_method=[
                MethodTotal(method=m, count=c, total=t)
                for m, c, t in self.expenses.totals_by_method(params)
            ],
        )

    def get(self, expense_id: uuid.UUID) -> Expense:
        expense = self.expenses.get(expense_id)
        if expense is None:
            raise NotFoundError("Expense not found", code="EXPENSE_NOT_FOUND")
        return expense

    def create(self, data: ExpenseCreate) -> Expense:
        expense_date = data.expense_date or business_today()
        category = self._valid_category(data.category_id)
        self._check_date(expense_date)
        expense = self.expenses.add(
            **data.model_dump(exclude={"expense_date"}),
            expense_date=expense_date,
            created_by_id=self.ctx.user.id,
        )
        expense.category = category
        self._record(
            "expense.created", expense, {"amount": str(expense.amount), "category": category.name}
        )
        self.db.commit()
        return expense

    def update(self, expense_id: uuid.UUID, data: ExpenseUpdate) -> Expense:
        expense = self.get(expense_id)
        changes = {
            key: value
            for key, value in data.model_dump(exclude_unset=True).items()
            if not (key in _REQUIRED and value is None) and getattr(expense, key) != value
        }
        if not changes:
            return expense
        if "category_id" in changes:
            expense.category = self._valid_category(
                changes["category_id"], current=expense.category
            )
        if "expense_date" in changes:
            self._check_date(changes["expense_date"])
        amount = changes.get("amount", expense.amount)
        if changes.get("gst_amount", expense.gst_amount) > amount:
            raise FieldValidationError([("gst_amount", "GST can't be more than the amount")])

        for key, value in changes.items():
            setattr(expense, key, value)
        self.db.flush()
        self._record("expense.updated", expense, {"fields": sorted(changes)})
        self.db.commit()
        return expense

    def delete(self, expense_id: uuid.UUID) -> None:
        expense = self.get(expense_id)
        expense.deleted_at = datetime.now(UTC)
        self._record(
            "expense.deleted",
            expense,
            {"amount": str(expense.amount), "category": expense.category.name},
        )
        self.db.commit()

    # ---- categories ---------------------------------------------------------------------

    def list_categories(self, *, include_archived: bool = False) -> list[ExpenseCategory]:
        return self.categories.list(include_archived=include_archived)

    def create_category(self, name: str) -> ExpenseCategory:
        self._ensure_name_free(name)
        with self._name_race_guard():
            category = self.categories.add(name=name)
        self._record_category("expense_category.created", category)
        self.db.commit()
        return category

    def rename_category(self, category_id: uuid.UUID, name: str) -> ExpenseCategory:
        category = self._get_category(category_id)
        if category.name == name:
            return category
        if not category.is_archived:
            self._ensure_name_free(name, exclude_id=category.id)
        with self._name_race_guard():
            category.name = name
        self._record_category("expense_category.renamed", category)
        self.db.commit()
        return category

    def set_category_archived(self, category_id: uuid.UUID, archived: bool) -> ExpenseCategory:
        """Archived categories stay on past expenses but can't be chosen for new ones."""
        category = self._get_category(category_id)
        if category.is_archived == archived:
            return category
        if not archived:
            self._ensure_name_free(category.name, exclude_id=category.id)
        with self._name_race_guard():
            category.archived_at = datetime.now(UTC) if archived else None
        self._record_category(
            "expense_category.archived" if archived else "expense_category.restored", category
        )
        self.db.commit()
        return category

    # ---- helpers ------------------------------------------------------------------------

    def _valid_category(
        self, category_id: uuid.UUID, *, current: ExpenseCategory | None = None
    ) -> ExpenseCategory:
        category = self.categories.get(category_id)  # None for other businesses' ids
        if category is None:
            raise FieldValidationError([("category_id", "Category not found")])
        if category.is_archived and (current is None or current.id != category.id):
            raise FieldValidationError([("category_id", "This category is archived")])
        return category

    def _check_date(self, value: date) -> None:
        if value > business_today():
            raise FieldValidationError([("expense_date", "Can't be in the future")])

    def _get_category(self, category_id: uuid.UUID) -> ExpenseCategory:
        category = self.categories.get(category_id)
        if category is None:
            raise NotFoundError("Category not found", code="CATEGORY_NOT_FOUND")
        return category

    def _ensure_name_free(self, name: str, *, exclude_id: uuid.UUID | None = None) -> None:
        if self.categories.find_active_by_name(name, exclude_id=exclude_id):
            raise ConflictError(
                "A category with this name already exists.",
                code="CATEGORY_EXISTS",
                details={"field": "name"},
            )

    @contextmanager
    def _name_race_guard(self) -> Iterator[None]:
        try:
            yield
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            raise ConflictError(
                "A category with this name already exists.",
                code="CATEGORY_EXISTS",
                details={"field": "name"},
            ) from None

    def _record(self, action: str, expense: Expense, details: dict[str, object]) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="expense",
            entity_id=expense.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )

    def _record_category(self, action: str, category: ExpenseCategory) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="expense_category",
            entity_id=category.id,
            details={"name": category.name},
            ip_address=self.ctx.client.ip_address,
        )
