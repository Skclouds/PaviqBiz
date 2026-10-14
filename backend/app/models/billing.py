"""PaviqBiz's own subscriptions and billing (Phase 19): what a business pays PaviqLabs.

Not to be confused with `sales` / `payments`, which are a business's dealings with its customers.
Payments are prepaid per period (monthly or yearly); nothing is charged automatically.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class BillingCycle(StrEnum):
    MONTHLY = "MONTHLY"
    YEARLY = "YEARLY"


class SubscriptionStatus(StrEnum):
    TRIALING = "TRIALING"  # free trial of a paid plan
    ACTIVE = "ACTIVE"  # paid period running, or the free Starter plan (no end date)
    PAST_DUE = "PAST_DUE"  # paid period ended; grace days before moving to Starter


class BillingPaymentStatus(StrEnum):
    CREATED = "CREATED"  # checkout opened, not paid (yet)
    PAID = "PAID"
    FAILED = "FAILED"


class BillingProvider(StrEnum):
    RAZORPAY = "RAZORPAY"
    FAKE = "FAKE"  # development only
    MANUAL = "MANUAL"  # recorded by PaviqLabs staff: bank transfer, or complimentary


def _enum(kind: type[StrEnum], length: int = 20) -> Enum:
    return Enum(kind, native_enum=False, length=length, create_constraint=False)


class Plan(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A plan businesses can be on. Prices are what the business pays, GST included.
    A limit of None means unlimited. Edited by platform admins; never deleted (old billing
    records point at it), only made unavailable."""

    __tablename__ = "plans"

    code: Mapped[str] = mapped_column(String(20), unique=True)  # STARTER / GROWTH / PRO
    name: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(200))
    price_monthly: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    price_yearly: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    max_members: Mapped[int | None] = mapped_column(Integer)
    max_sales_per_month: Mapped[int | None] = mapped_column(Integer)
    # AI assistant answers a month (Phase 20); only matters with the AI_ASSISTANT feature.
    max_ai_questions_per_month: Mapped[int | None] = mapped_column(Integer)
    features: Mapped[list[str]] = mapped_column(JSONB, default=list)  # app.billing.plans.Feature
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    is_available: Mapped[bool] = mapped_column(Boolean, server_default=true(), default=True)

    @property
    def is_free(self) -> bool:
        return self.price_monthly == 0 and self.price_yearly == 0

    def price(self, cycle: BillingCycle) -> Decimal:
        return self.price_yearly if cycle is BillingCycle.YEARLY else self.price_monthly


class Subscription(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """Exactly one per business: which plan it's on and until when."""

    __tablename__ = "subscriptions"
    __table_args__ = (
        UniqueConstraint("organization_id"),
        Index("ix_subscriptions_status", "status"),
    )

    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plans.id", ondelete="RESTRICT"))
    status: Mapped[SubscriptionStatus] = mapped_column(_enum(SubscriptionStatus))
    cycle: Mapped[BillingCycle | None] = mapped_column(_enum(BillingCycle, 10))
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    current_period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    grace_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Which reminder emails have gone out for the current trial/period (so each goes once).
    reminders_sent: Mapped[list[str]] = mapped_column(JSONB, default=list)

    plan: Mapped[Plan] = relationship(lazy="joined")


class BillingPayment(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """A billing record: one payment (or attempt) for one period of one plan. Once PAID it is
    never changed, except `applied_at` (when its period started counting)."""

    __tablename__ = "billing_payments"
    __table_args__ = (
        Index("ix_billing_payments_org_created", "organization_id", "created_at"),
        Index("ix_billing_payments_due", "status", "applied_at", "period_start"),
        UniqueConstraint(
            "provider", "provider_order_id", name="uq_billing_payments_provider_order"
        ),
        UniqueConstraint(
            "provider", "provider_payment_id", name="uq_billing_payments_provider_payment"
        ),
    )

    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plans.id", ondelete="RESTRICT"))
    plan_name: Mapped[str] = mapped_column(String(40))  # as it was when paid
    cycle: Mapped[BillingCycle] = mapped_column(_enum(BillingCycle, 10))
    status: Mapped[BillingPaymentStatus] = mapped_column(_enum(BillingPaymentStatus))
    provider: Mapped[BillingProvider] = mapped_column(_enum(BillingProvider))
    provider_order_id: Mapped[str | None] = mapped_column(String(64))
    provider_payment_id: Mapped[str | None] = mapped_column(String(64))
    list_price: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    credit: Mapped[Decimal] = mapped_column(Numeric(10, 2))  # unused days of the old plan
    amount: Mapped[Decimal] = mapped_column(Numeric(10, 2))  # charged, GST included
    # Tax invoice breakdown (when PaviqLabs' GSTIN is configured), fixed when paid.
    taxable_value: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    cgst: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    sgst: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    igst: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    invoice_number: Mapped[str | None] = mapped_column(String(30), unique=True)
    seller_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    buyer_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # "now" = the period starts as soon as it's paid (new plan / upgrade); "after" = it follows
    # the current paid period (renewal, or moving to a cheaper plan).
    starts: Mapped[str] = mapped_column(String(10), default="now")
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    failure_reason: Mapped[str | None] = mapped_column(String(300))
    reference: Mapped[str | None] = mapped_column(String(100))  # manual: bank reference
    note: Mapped[str | None] = mapped_column(String(300))  # manual: why (staff only)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    plan: Mapped[Plan] = relationship(lazy="joined")


class BillingInvoiceCounter(Base):
    """Invoice numbers run in sequence per Indian financial year: PB/2026-27/0001."""

    __tablename__ = "billing_invoice_counters"

    financial_year: Mapped[str] = mapped_column(String(7), primary_key=True)  # "2026-27"
    last_number: Mapped[int] = mapped_column(Integer, default=0)
