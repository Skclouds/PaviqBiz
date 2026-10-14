"""Public website data (no session). Only what PaviqLabs is happy for anyone to read."""

from typing import Literal

from pydantic import BaseModel

from app.schemas.types import Money


class PublicPlanOut(BaseModel):
    """While pricing isn't published, prices and limits are withheld (None) and must not be
    shown: only the plan's name and which features it includes are public."""

    code: str
    name: str
    description: str
    price_monthly: Money | None
    price_yearly: Money | None
    max_members: int | None  # None = no limit (when published)
    max_sales_per_month: int | None
    max_ai_questions_per_month: int | None
    features: list[str]
    is_free: bool


class PublicPricingOut(BaseModel):
    """The same `plans` rows billing enforces. While `published` is false, plan names and
    features are shown but prices, limits and commercial terms are withheld (they may still be
    placeholders)."""

    published: bool
    plans: list[PublicPlanOut]
    trial_days: int | None  # free trial for new businesses (published only)
    trial_plan_name: str | None  # the plan the trial is of (published only)
    grace_days: int | None  # paid features kept after a period ends (published only)
    gst_invoices: bool  # PaviqLabs issues GST tax invoices (prices include GST)
    online_payment: Literal["razorpay", "test", "unavailable"]
    support_email: str | None
    assistant_available: bool  # the AI assistant is switched on for this deployment
