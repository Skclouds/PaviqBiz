"""Platform admin console (Phase 19). Business metadata, plans and billing only: never a
business's customers, products, sales or payments."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.billing.plans import Feature
from app.models.billing import BillingCycle, SubscriptionStatus
from app.schemas.billing import BillingPaymentOut, PlanOut, SubscriptionOut, UsageOut
from app.schemas.types import Money

PlanPrice = Annotated[Decimal, Field(ge=0, le=Decimal("999999.99"), decimal_places=2)]
Note = Annotated[str, Field(min_length=3, max_length=300)]


class BusinessRowOut(BaseModel):
    id: uuid.UUID
    name: str
    city: str | None
    state: str | None
    created_at: datetime
    owner_name: str | None
    owner_email: str | None
    members: int
    plan_code: str
    plan_name: str
    status: SubscriptionStatus
    trial_ends_at: datetime | None
    current_period_end: datetime | None
    suspended: bool


class OwnerOut(BaseModel):
    full_name: str
    email: str
    email_verified: bool


class BusinessDetailOut(BaseModel):
    id: uuid.UUID
    name: str
    business_type: str | None
    phone: str | None
    email: str | None
    city: str | None
    state: str | None
    gstin: str | None
    created_at: datetime
    suspended_at: datetime | None
    suspension_reason: str | None
    owners: list[OwnerOut]
    subscription: SubscriptionOut
    usage: UsageOut
    payments: list[BillingPaymentOut]
    total_paid: Money


class ExtendTrialIn(BaseModel):
    days: int = Field(ge=1, le=60)
    note: Note


class ManualPaymentIn(BaseModel):
    """A bank transfer received outside Razorpay, or a complimentary period (amount 0)."""

    plan_code: str = Field(min_length=1, max_length=20)
    cycle: BillingCycle
    amount: PlanPrice
    reference: str | None = Field(default=None, max_length=100)
    note: Note


class SuspendIn(BaseModel):
    reason: Note


class ReasonIn(BaseModel):
    note: Note


class PlanUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=40)
    description: str | None = Field(default=None, min_length=3, max_length=200)
    price_monthly: PlanPrice | None = None
    price_yearly: PlanPrice | None = None
    max_members: int | None = Field(default=None, ge=1, le=10000)
    max_sales_per_month: int | None = Field(default=None, ge=1, le=10_000_000)
    max_ai_questions_per_month: int | None = Field(default=None, ge=1, le=100_000)
    features: list[Feature] | None = None
    is_available: bool | None = None
    note: Note

    @field_validator("features")
    @classmethod
    def _unique(cls, value: list[Feature] | None) -> list[Feature] | None:
        return sorted(set(value)) if value is not None else None


class AdminPlanOut(PlanOut):
    businesses: int  # currently on this plan


class AuditEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    action: str
    admin_name: str | None
    organization_id: uuid.UUID | None
    organization_name: str | None
    details: dict[str, Any] | None
    ip_address: str | None
    created_at: datetime


class PlatformOverviewOut(BaseModel):
    businesses: int
    trialing: int
    paying: int  # on a paid plan with a running or grace period
    past_due: int
    suspended: int
    revenue_this_month: Money  # PAID billing records this calendar month (GST included)
