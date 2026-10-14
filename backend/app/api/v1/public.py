"""Public website endpoints (Phase 19 landing page). No session, nothing tenant-specific."""

from typing import Literal

from fastapi import APIRouter, Response

from app.api.dependencies import AppSettings, DbSession
from app.assistant.provider import get_model
from app.billing.plans import TRIAL_PLAN_CODE
from app.models.billing import Plan
from app.schemas.common import ApiResponse
from app.schemas.public import PublicPlanOut, PublicPricingOut
from app.services.billing_service import available_plans

router = APIRouter(prefix="/public", tags=["public"])

ONLINE_PAYMENT: dict[str, Literal["razorpay", "test", "unavailable"]] = {
    "razorpay": "razorpay",
    "fake": "test",
}


def _public_plan(plan: Plan, published: bool) -> PublicPlanOut:
    if published:
        return PublicPlanOut.model_validate(plan, from_attributes=True)
    return PublicPlanOut(
        code=plan.code,
        name=plan.name,
        description=plan.description,
        price_monthly=None,
        price_yearly=None,
        max_members=None,
        max_sales_per_month=None,
        max_ai_questions_per_month=None,
        features=list(plan.features or []),
        is_free=plan.is_free,
    )


@router.get("/pricing", response_model=ApiResponse[PublicPricingOut])
def public_pricing(
    db: DbSession, settings: AppSettings, response: Response
) -> ApiResponse[PublicPricingOut]:
    """Plans on offer, straight from the plans table that billing enforces, so the website can't
    contradict what a business sees in Settings → Plan & billing."""
    published = settings.PUBLISH_PRICING
    mode = settings.payment_provider
    plans = available_plans(db)
    trial = next((p for p in plans if p.code == TRIAL_PLAN_CODE), None)
    trial_on = published and settings.TRIAL_DAYS > 0 and trial is not None
    response.headers["Cache-Control"] = "public, max-age=300"
    return ApiResponse(
        data=PublicPricingOut(
            published=published,
            plans=[_public_plan(p, published) for p in plans],
            trial_days=settings.TRIAL_DAYS if trial_on else None,
            trial_plan_name=trial.name if trial_on and trial else None,
            grace_days=settings.BILLING_GRACE_DAYS if published else None,
            gst_invoices=bool(settings.BILLING_SELLER_GSTIN),
            online_payment=ONLINE_PAYMENT.get(mode, "unavailable"),
            support_email=settings.BILLING_SUPPORT_EMAIL,
            assistant_available=get_model(settings) is not None,
        )
    )
