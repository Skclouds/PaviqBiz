import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.customer import Customer

if TYPE_CHECKING:
    from app.models.sale import Sale


class PaymentMethod(StrEnum):
    CASH = "CASH"
    UPI = "UPI"
    CARD = "CARD"
    BANK_TRANSFER = "BANK_TRANSFER"
    CHEQUE = "CHEQUE"
    OTHER = "OTHER"


class Payment(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """Money received against a sale. Never deleted: a mistaken payment is voided (kept with a
    reason) and stops counting towards the sale's amount_paid."""

    __tablename__ = "payments"
    __table_args__ = (
        Index("ix_payments_org_date", "organization_id", "payment_date"),
        Index("ix_payments_sale", "sale_id"),
        Index("ix_payments_org_customer_date", "organization_id", "customer_id", "payment_date"),
    )

    sale_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sales.id", ondelete="RESTRICT"))
    # Copied from the sale so customer statements don't need a join through sales.
    customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT")
    )
    payment_date: Mapped[date] = mapped_column(Date)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    method: Mapped[PaymentMethod] = mapped_column(
        Enum(PaymentMethod, native_enum=False, length=16, create_constraint=False)
    )
    reference: Mapped[str | None] = mapped_column(String(100))
    notes: Mapped[str | None] = mapped_column(String(500))
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    void_reason: Mapped[str | None] = mapped_column(String(300))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    sale: Mapped["Sale"] = relationship(back_populates="payments", lazy="joined")
    customer: Mapped[Customer | None] = relationship(lazy="joined")

    @property
    def is_voided(self) -> bool:
        return self.voided_at is not None

    @property
    def sale_display_number(self) -> str:
        return self.sale.display_number
