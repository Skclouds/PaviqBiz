import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Index, Numeric, String, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.payment import PaymentMethod

# Created for every new business (and backfilled for existing ones by migration 0006).
DEFAULT_EXPENSE_CATEGORIES = (
    "Rent",
    "Salaries & wages",
    "Electricity & utilities",
    "Purchases / stock",
    "Transport & fuel",
    "Phone & internet",
    "Repairs & maintenance",
    "Marketing",
    "Office supplies",
    "Taxes & fees",
    "Other",
)


class ExpenseCategory(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    __tablename__ = "expense_categories"

    name: Mapped[str] = mapped_column(String(60))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None


Index(
    "uq_expense_categories_org_name_active",
    ExpenseCategory.organization_id,
    func.lower(ExpenseCategory.name),
    unique=True,
    postgresql_where=text("archived_at IS NULL"),
)


class Expense(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """Money spent by the business. Deleting sets deleted_at (kept for the audit trail)."""

    __tablename__ = "expenses"
    __table_args__ = (
        Index("ix_expenses_org_date", "organization_id", "expense_date"),
        Index("ix_expenses_org_category_date", "organization_id", "category_id", "expense_date"),
    )

    expense_date: Mapped[date] = mapped_column(Date)
    category_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("expense_categories.id", ondelete="RESTRICT")
    )
    # Total paid, including any GST.
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    # GST included in `amount`, if the bill shows it (for input tax credit tracking).
    gst_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0"))
    payee: Mapped[str | None] = mapped_column(String(120))
    payment_method: Mapped[PaymentMethod] = mapped_column(
        Enum(PaymentMethod, native_enum=False, length=16, create_constraint=False)
    )
    reference: Mapped[str | None] = mapped_column(String(100))
    notes: Mapped[str | None] = mapped_column(String(500))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    category: Mapped[ExpenseCategory] = relationship(lazy="joined")
