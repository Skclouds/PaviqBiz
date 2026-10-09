"""What a business's plan allows, checked on the server before the action happens.

UI hints (disabled buttons, upgrade prompts) are a convenience; these checks are the rule.
Limits stop *new* things only: going over (e.g. after moving to a smaller plan) never hides or
deletes existing data, and existing team members keep their access.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime, time
from zoneinfo import ZoneInfo

from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.billing.plans import FEATURE_LABELS, Feature, Limit
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.models.account_token import AccountToken, TokenPurpose
from app.models.base import utc_now
from app.models.billing import Subscription
from app.models.organization import OrganizationMember
from app.models.sale import Sale


class PlanLimitError(AppError):
    """The business's plan doesn't allow this (yet). Shown as-is to the person."""

    status_code = status.HTTP_403_FORBIDDEN
    code = "PLAN_LIMIT_REACHED"


UPGRADE_HINT = "The owner can upgrade in Settings → Plan & billing."


def get_subscription(
    db: Session, organization_id: uuid.UUID, *, lock: bool = False
) -> Subscription:
    stmt = select(Subscription).where(Subscription.organization_id == organization_id)
    if lock:
        stmt = stmt.with_for_update(of=Subscription)
    subscription = db.scalar(stmt)
    if subscription is None:  # every business gets one when it's created (and in migration 0017)
        raise RuntimeError(f"organization {organization_id} has no subscription")
    return subscription


def has_feature(subscription: Subscription, feature: Feature) -> bool:
    return feature.value in (subscription.plan.features or [])


def require_feature(db: Session, organization_id: uuid.UUID, feature: Feature) -> None:
    subscription = get_subscription(db, organization_id)
    if not has_feature(subscription, feature):
        raise PlanLimitError(
            f"{FEATURE_LABELS[feature]} isn't included in the {subscription.plan.name} plan. "
            f"{UPGRADE_HINT}",
            code="FEATURE_NOT_IN_PLAN",
            details={"feature": feature.value, "plan": subscription.plan.code},
        )


def month_start_utc(now: datetime | None = None) -> datetime:
    """Start of the current calendar month in the business timezone (limits reset on the 1st)."""
    zone = ZoneInfo(get_settings().BUSINESS_TIMEZONE)
    local = (now or utc_now()).astimezone(zone)
    return datetime.combine(local.date().replace(day=1), time.min, tzinfo=zone)


@dataclass(frozen=True)
class Usage:
    members: int
    pending_invitations: int
    sales_this_month: int


def usage(db: Session, organization_id: uuid.UUID, now: datetime | None = None) -> Usage:
    members = db.scalar(
        select(func.count())
        .select_from(OrganizationMember)
        .where(OrganizationMember.organization_id == organization_id)
    )
    return Usage(
        members=members or 0,
        pending_invitations=_pending_invitations(db, organization_id, now),
        # Cancelled sales count too: the limit is on sales recorded, not kept.
        sales_this_month=db.scalar(
            select(func.count())
            .select_from(Sale)
            .where(Sale.organization_id == organization_id, Sale.created_at >= month_start_utc(now))
        )
        or 0,
    )


def _pending_invitations(
    db: Session,
    organization_id: uuid.UUID,
    now: datetime | None = None,
    *,
    except_email: str | None = None,
) -> int:
    stmt = (
        select(func.count())
        .select_from(AccountToken)
        .where(
            AccountToken.organization_id == organization_id,
            AccountToken.purpose == TokenPurpose.INVITATION,
            AccountToken.used_at.is_(None),
            AccountToken.revoked_at.is_(None),
            AccountToken.expires_at > (now or utc_now()),
        )
    )
    if except_email:
        stmt = stmt.where(AccountToken.email != except_email)
    return db.scalar(stmt) or 0


def check_member_limit(
    db: Session,
    organization_id: uuid.UUID,
    *,
    inviting_email: str | None = None,
    for_invitee: bool = False,
) -> None:
    """Before adding a member or sending an invitation. Open invitations count as seats (an
    invitation for `inviting_email` is being replaced, so it doesn't count). When an invitee
    accepts, their own invitation already held a seat: only actual members are counted."""
    subscription = get_subscription(db, organization_id, lock=True)
    limit = subscription.plan.max_members
    if limit is None:
        return
    seats = usage(db, organization_id).members
    if not for_invitee:
        seats += _pending_invitations(db, organization_id, except_email=inviting_email)
    if seats < limit:
        return
    if for_invitee:
        message = (
            "This business has reached the number of team members its plan allows. Ask the "
            "owner to upgrade the plan or remove someone, then open the link again."
        )
    else:
        message = (
            f"The {subscription.plan.name} plan allows {limit} team members (including "
            f"invitations not yet accepted). Remove someone or cancel an invitation, or upgrade. "
            f"{UPGRADE_HINT}"
        )
    raise PlanLimitError(message, details={"limit": Limit.MEMBERS.value, "allowed": limit})


def check_sales_limit(db: Session, organization_id: uuid.UUID) -> None:
    """Before recording a sale. Callers hold the organization's row lock (sale numbering), so
    two simultaneous sales can't both squeeze under the limit."""
    subscription = get_subscription(db, organization_id)
    limit = subscription.plan.max_sales_per_month
    if limit is None:
        return
    if usage(db, organization_id).sales_this_month >= limit:
        raise PlanLimitError(
            f"You've recorded {limit} sales this month, the most the {subscription.plan.name} "
            f"plan allows. Sales already recorded are safe and you can still take payments. "
            f"The limit resets on the 1st. {UPGRADE_HINT}",
            details={"limit": Limit.SALES_PER_MONTH.value, "allowed": limit},
        )
