"""PaviqBiz plans and billing (Phase 19)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.billing import (
    BillingCycle,
    BillingPaymentStatus,
    BillingProvider,
    SubscriptionStatus,
)
from app.schemas.types import Money


class PlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name: str
    description: str
    price_monthly: Money
    price_yearly: Money
    max_members: int | None
    max_sales_per_month: int | None
    max_ai_questions_per_month: int | None
    features: list[str]
    is_free: bool
    is_available: bool


class QueuedPeriodOut(BaseModel):
    plan_name: str
    cycle: BillingCycle
    period_start: datetime | None
    period_end: datetime | None


class SubscriptionOut(BaseModel):
    plan: PlanOut
    status: SubscriptionStatus
    cycle: BillingCycle | None
    trial_ends_at: datetime | None
    current_period_start: datetime | None
    current_period_end: datetime | None
    grace_ends_at: datetime | None
    # Already paid, starting when the current period ends.
    queued: list[QueuedPeriodOut]


class UsageOut(BaseModel):
    members: int
    pending_invitations: int
    max_members: int | None
    sales_this_month: int
    max_sales_per_month: int | None


class QuoteOut(BaseModel):
    """What choosing this plan and cycle would cost right now, and when it would start."""

    plan_code: str
    cycle: BillingCycle
    list_price: Money
    credit: Money  # unused days of the current paid plan, taken off the price
    amount: Money  # to pay now, GST included
    starts: Literal["now", "after"]
    starts_on: datetime | None  # "after": when the current paid period ends
    blocked_reason: str | None  # why this can't be bought right now


class BillingSummaryOut(BaseModel):
    subscription: SubscriptionOut
    usage: UsageOut
    plans: list[PlanOut]
    quotes: list[QuoteOut]
    payment_mode: Literal["razorpay", "fake", "disabled"]
    gst_invoices: bool  # billing records are GST tax invoices (PaviqLabs' GSTIN is set)
    support_email: str | None


class CheckoutIn(BaseModel):
    plan_code: str = Field(min_length=1, max_length=20)
    cycle: BillingCycle


class CheckoutOut(BaseModel):
    payment_id: uuid.UUID
    provider: Literal["razorpay", "fake"]
    key_id: str | None  # Razorpay public key (never the secret)
    order_id: str
    amount: Money
    amount_paise: int
    currency: Literal["INR"] = "INR"
    plan_name: str
    cycle: BillingCycle
    starts: Literal["now", "after"]
    business_name: str
    prefill_name: str
    prefill_email: str


class VerifyIn(BaseModel):
    provider_payment_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_\-]+$")
    signature: str = Field(min_length=1, max_length=128)


class FailureIn(BaseModel):
    reason: str | None = Field(default=None, max_length=300)


class BillingPaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    plan_name: str
    cycle: BillingCycle
    status: BillingPaymentStatus
    provider: BillingProvider
    list_price: Money
    credit: Money
    amount: Money
    invoice_number: str | None
    period_start: datetime | None
    period_end: datetime | None
    paid_at: datetime | None
    failure_reason: str | None
    reference: str | None
    created_at: datetime


class PaymentResultOut(BaseModel):
    payment: BillingPaymentOut
    subscription: SubscriptionOut


class SessionSubscriptionOut(BaseModel):
    """The small part of the plan every screen needs (in the session response)."""

    plan_code: str
    plan_name: str
    status: SubscriptionStatus
    features: list[str]
    trial_ends_at: datetime | None
    current_period_end: datetime | None
    grace_ends_at: datetime | None
    renewal_paid: bool  # the next period is already paid for
