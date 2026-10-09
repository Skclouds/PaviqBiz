"""Collections (Phase 15): promises to pay and the follow-up log for chasing customer dues."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Index, Numeric, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, UUIDPrimaryKeyMixin, utc_now
from app.models.user import User


class PromiseStatus(StrEnum):
    ACTIVE = "ACTIVE"
    CANCELLED = "CANCELLED"  # withdrawn, or replaced by a newer promise


class PromiseOutcome(StrEnum):
    """Worked out from the payments actually received, never set by hand."""

    PENDING = "PENDING"  # date not passed, money not (fully) in yet
    KEPT = "KEPT"  # payments received from `made_on` to `promised_date` cover the amount
    BROKEN = "BROKEN"  # date passed without enough money
    CANCELLED = "CANCELLED"


class PaymentPromise(UUIDPrimaryKeyMixin, OrganizationScopedMixin, Base):
    """ "I'll pay ₹5,000 by Friday." Kept when the customer's payments dated from the day the
    promise was made through the promised date add up to the amount."""

    __tablename__ = "payment_promises"
    __table_args__ = (
        Index(
            "ix_payment_promises_org_customer_created",
            "organization_id",
            "customer_id",
            "created_at",
        ),
        Index(
            "ix_payment_promises_org_date_active",
            "organization_id",
            "promised_date",
            postgresql_where=text("status = 'ACTIVE'"),
        ),
    )

    customer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    made_on: Mapped[date] = mapped_column(Date)  # business date the promise was recorded
    promised_date: Mapped[date] = mapped_column(Date)
    note: Mapped[str | None] = mapped_column(String(300))
    status: Mapped[PromiseStatus] = mapped_column(
        Enum(PromiseStatus, native_enum=False, length=12, create_constraint=False),
        default=PromiseStatus.ACTIVE,
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(300))
    # Set by the worker when it sent the "due today" / "missed" alert, so each goes out once.
    due_alerted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    broken_alerted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    created_by: Mapped[User | None] = relationship(lazy="joined")


class FollowUpKind(StrEnum):
    WHATSAPP = "WHATSAPP"
    CALL = "CALL"
    SMS = "SMS"
    EMAIL = "EMAIL"
    VISIT = "VISIT"
    NOTE = "NOTE"


class CollectionFollowUp(UUIDPrimaryKeyMixin, OrganizationScopedMixin, Base):
    """One contact made (or note written) while chasing a customer's dues. Append-only."""

    __tablename__ = "collection_followups"
    __table_args__ = (
        Index(
            "ix_collection_followups_org_customer_created",
            "organization_id",
            "customer_id",
            "created_at",
        ),
    )

    customer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"))
    kind: Mapped[FollowUpKind] = mapped_column(
        Enum(FollowUpKind, native_enum=False, length=12, create_constraint=False)
    )
    note: Mapped[str | None] = mapped_column(String(500))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    created_by: Mapped[User | None] = relationship(lazy="joined")
