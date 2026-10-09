"""PaviqBiz subscriptions: trials, prepaid periods, upgrades, renewals and the lifecycle.

Rules (also in docs/BILLING.md):
- New businesses get a TRIAL_DAYS trial of Growth, then move to Starter (free) unless they pay.
- Payment buys one period (a month or a year) of a plan. Nothing is charged automatically.
- Same plan again = renewal: the new period follows the current one (pay early, lose nothing).
- A more expensive plan starts at once; the unused part of the current paid period is taken
  off the price. Upgrading from yearly to monthly isn't possible mid-period.
- A cheaper plan starts when the current paid period ends.
- When a paid period ends without renewal: BILLING_GRACE_DAYS of grace (PAST_DUE, features
  kept), then Starter. Data is never deleted or hidden.
A period is granted only after the payment is confirmed with the provider (signature + status
+ amount), exactly once, whether the browser or the webhook reports it first.
"""

import calendar
import json
import logging
import uuid
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.billing.entitlements import get_subscription, usage
from app.billing.plans import STARTER_CODE, TRIAL_PLAN_CODE
from app.billing.provider import (
    PaymentProvider,
    PaymentProviderError,
    get_payment_provider,
)
from app.core.config import get_settings
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.core.permissions import Role
from app.jobs.queue import enqueue
from app.models.base import utc_now
from app.models.billing import (
    BillingCycle,
    BillingInvoiceCounter,
    BillingPayment,
    BillingPaymentStatus,
    BillingProvider,
    Plan,
    Subscription,
    SubscriptionStatus,
)
from app.models.organization import Organization, OrganizationMember
from app.repositories.base import TenantRepository
from app.schemas.billing import (
    BillingPaymentOut,
    BillingSummaryOut,
    CheckoutIn,
    CheckoutOut,
    PaymentResultOut,
    PlanOut,
    QueuedPeriodOut,
    QuoteOut,
    SessionSubscriptionOut,
    SubscriptionOut,
    UsageOut,
    VerifyIn,
)
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.utils.gst import business_state_code, split_tax, supply_type
from app.utils.periods import financial_year_start

logger = logging.getLogger("app.billing")

PAISA = Decimal("0.01")
ZERO = Decimal("0.00")
CHECKOUT_REUSE = timedelta(minutes=30)  # a repeated click reuses the order just created


class PaymentNotConfirmedError(AppError):
    status_code = 402
    code = "PAYMENT_NOT_CONFIRMED"
    message = (
        "We couldn't confirm this payment. If money was taken from your account, it will be "
        "confirmed automatically within a few minutes, or refunded by Razorpay."
    )


# ---- plans and periods -------------------------------------------------------------------


def plan_by_code(db: Session, code: str) -> Plan | None:
    return db.scalar(select(Plan).where(Plan.code == code.upper()))


def available_plans(db: Session) -> list[Plan]:
    return list(db.scalars(select(Plan).where(Plan.is_available).order_by(Plan.sort_order)))


def _starter(db: Session) -> Plan:
    plan = plan_by_code(db, STARTER_CODE)
    if plan is None:  # seeded by migration 0017; admins can't delete plans
        raise RuntimeError("The Starter plan is missing")
    return plan


def add_period(start: datetime, cycle: BillingCycle) -> datetime:
    """One calendar month/year later, on the same local (IST) day and time; 31 Jan + 1 month
    = 28/29 Feb."""
    zone = ZoneInfo(get_settings().BUSINESS_TIMEZONE)
    local = start.astimezone(zone)
    months = 12 if cycle == BillingCycle.YEARLY else 1
    index = local.year * 12 + local.month - 1 + months
    year, month = divmod(index, 12)
    month += 1
    day = min(local.day, calendar.monthrange(year, month)[1])
    return local.replace(year=year, month=month, day=day).astimezone(start.tzinfo)


def start_trial(db: Session, organization_id: uuid.UUID, now: datetime | None = None) -> None:
    """A new business: TRIAL_DAYS of Growth (or straight onto Starter when trials are off).
    The caller commits."""
    now = now or utc_now()
    days = get_settings().TRIAL_DAYS
    trial_plan = plan_by_code(db, TRIAL_PLAN_CODE)
    if days and trial_plan is not None and trial_plan.is_available:
        subscription = Subscription(
            organization_id=organization_id,
            plan_id=trial_plan.id,
            status=SubscriptionStatus.TRIALING,
            trial_ends_at=now + timedelta(days=days),
            reminders_sent=[],
        )
    else:
        subscription = Subscription(
            organization_id=organization_id,
            plan_id=_starter(db).id,
            status=SubscriptionStatus.ACTIVE,
            reminders_sent=[],
        )
    db.add(subscription)
    db.flush()


def _queued(db: Session, organization_id: uuid.UUID) -> list[BillingPayment]:
    """Paid periods that haven't started yet, in order."""
    return list(
        db.scalars(
            select(BillingPayment)
            .where(
                BillingPayment.organization_id == organization_id,
                BillingPayment.status == BillingPaymentStatus.PAID,
                BillingPayment.applied_at.is_(None),
            )
            .order_by(BillingPayment.period_start)
        )
    )


def _has_paid_period(subscription: Subscription) -> bool:
    return (
        subscription.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE)
        and subscription.current_period_end is not None
        and not subscription.plan.is_free
    )


def _current_payment(
    db: Session, subscription: Subscription, now: datetime
) -> BillingPayment | None:
    """The payment that bought the period running now (for unused-days credit)."""
    return db.scalar(
        select(BillingPayment)
        .where(
            BillingPayment.organization_id == subscription.organization_id,
            BillingPayment.status == BillingPaymentStatus.PAID,
            BillingPayment.applied_at.is_not(None),
            BillingPayment.plan_id == subscription.plan_id,
            BillingPayment.period_start <= now,
            BillingPayment.period_end > now,
        )
        .order_by(BillingPayment.period_start.desc())
        .limit(1)
    )


def unused_credit(db: Session, subscription: Subscription, now: datetime) -> Decimal:
    """The value of the paid period still to run: what it was worth (price paid + credit that
    went into it) × whole days left / days in the period. Counting whole days keeps the price
    the same all day, so what the owner confirms is exactly what they're charged. Today is
    never credited. Complimentary periods are worth nothing."""
    payment = _current_payment(db, subscription, now)
    if payment is None or payment.period_start is None or payment.period_end is None:
        return ZERO
    total = (payment.period_end - payment.period_start).days
    left = (payment.period_end - now).days  # whole days only
    if total <= 0 or left <= 0:
        return ZERO
    value = payment.amount + payment.credit
    return (value * left / total).quantize(PAISA, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Quote:
    plan: Plan
    cycle: BillingCycle
    list_price: Decimal
    credit: Decimal
    amount: Decimal
    starts: Literal["now", "after"]
    starts_on: datetime | None
    blocked_reason: str | None = None

    def out(self) -> QuoteOut:
        return QuoteOut(
            plan_code=self.plan.code,
            cycle=self.cycle,
            list_price=self.list_price,
            credit=self.credit,
            amount=self.amount,
            starts=self.starts,
            starts_on=self.starts_on,
            blocked_reason=self.blocked_reason,
        )


def _paid_until(db: Session, subscription: Subscription, now: datetime) -> datetime:
    """When everything already paid for runs out (current period and any queued ones)."""
    ends = [p.period_end for p in _queued(db, subscription.organization_id) if p.period_end]
    if _has_paid_period(subscription) and subscription.current_period_end:
        ends.append(subscription.current_period_end)
    return max([now, *ends])


def quote(
    db: Session, subscription: Subscription, plan: Plan, cycle: BillingCycle, now: datetime
) -> Quote:
    price = plan.price(cycle)

    def make(
        starts: Literal["now", "after"], starts_on: datetime | None, credit: Decimal = ZERO
    ) -> Quote:
        return Quote(
            plan=plan, cycle=cycle, list_price=price, credit=credit, amount=price - credit,
            starts=starts, starts_on=starts_on,
        )  # fmt: skip

    def blocked(reason: str) -> Quote:
        return replace(make("now", None), blocked_reason=reason)

    if plan.is_free:
        return blocked(
            f"{plan.name} is free. You move to it automatically when a paid plan or trial ends."
        )
    if not plan.is_available:
        return blocked(f"The {plan.name} plan is no longer offered.")
    queued = _queued(db, subscription.organization_id)
    if queued and queued[-1].plan_id != plan.id:
        return blocked(
            "You've already paid for your next period. Plan changes can be made after it "
            "starts, or contact support."
        )

    current = subscription.plan
    running = (
        _has_paid_period(subscription)
        and subscription.status is SubscriptionStatus.ACTIVE
        and subscription.current_period_end is not None
        and subscription.current_period_end > now
    )
    if not running:  # trial, Starter, or a paid period that has ended (grace): start today
        return make("now", now)
    paid_until = _paid_until(db, subscription, now)
    if plan.id == current.id or plan.price_monthly <= current.price_monthly:
        # Renewal, or a cheaper plan: follows what's already paid for.
        return make("after", paid_until)
    # An upgrade: starts now, unused days of the current period come off the price.
    if subscription.cycle is BillingCycle.YEARLY and cycle is BillingCycle.MONTHLY:
        return blocked(
            "You're on yearly billing. Choose yearly to upgrade now, or switch to monthly when "
            "your current period ends."
        )
    if queued:
        return blocked("You've already paid for your next period. Upgrade after it starts.")
    credit = min(unused_credit(db, subscription, now), price)
    amount = max(price - credit, Decimal("1.00"))  # a payment must be at least ₹1
    return make("now", now, credit=price - amount)


# ---- views -----------------------------------------------------------------------------


def subscription_view(db: Session, subscription: Subscription) -> SubscriptionOut:
    return SubscriptionOut(
        plan=PlanOut.model_validate(subscription.plan),
        status=subscription.status,
        cycle=subscription.cycle,
        trial_ends_at=subscription.trial_ends_at,
        current_period_start=subscription.current_period_start,
        current_period_end=subscription.current_period_end,
        grace_ends_at=subscription.grace_ends_at,
        queued=[
            QueuedPeriodOut(
                plan_name=p.plan_name,
                cycle=p.cycle,
                period_start=p.period_start,
                period_end=p.period_end,
            )
            for p in _queued(db, subscription.organization_id)
        ],
    )


def session_subscription(db: Session, organization_id: uuid.UUID) -> SessionSubscriptionOut:
    subscription = get_subscription(db, organization_id)
    return SessionSubscriptionOut(
        plan_code=subscription.plan.code,
        plan_name=subscription.plan.name,
        status=subscription.status,
        features=list(subscription.plan.features or []),
        trial_ends_at=subscription.trial_ends_at,
        current_period_end=subscription.current_period_end,
        grace_ends_at=subscription.grace_ends_at,
        renewal_paid=bool(_queued(db, organization_id)),
    )


def payment_mode() -> Literal["razorpay", "fake", "disabled"]:
    mode = get_settings().payment_provider
    return mode if mode in ("razorpay", "fake") else "disabled"  # type: ignore[return-value]


# ---- confirming payments -------------------------------------------------------------------


def _next_invoice_number(db: Session, now: datetime) -> str:
    zone = ZoneInfo(get_settings().BUSINESS_TIMEZONE)
    start = financial_year_start(now.astimezone(zone).date())
    fy = f"{start.year}-{str(start.year + 1)[-2:]}"
    number = db.scalar(
        insert(BillingInvoiceCounter)
        .values(financial_year=fy, last_number=1)
        .on_conflict_do_update(
            index_elements=["financial_year"],
            set_={"last_number": BillingInvoiceCounter.last_number + 1},
        )
        .returning(BillingInvoiceCounter.last_number)
    )
    return f"PB/{fy}/{number:04d}"


def _snapshots(organization: Organization) -> tuple[dict[str, Any], dict[str, Any]]:
    settings = get_settings()
    seller = {
        "name": settings.BILLING_SELLER_NAME,
        "address": settings.BILLING_SELLER_ADDRESS,
        "gstin": settings.BILLING_SELLER_GSTIN,
        "state_code": business_state_code(
            gstin=settings.BILLING_SELLER_GSTIN, state=settings.BILLING_SELLER_STATE
        ),
    }
    buyer = {
        "name": organization.name,
        "address": organization.address,
        "city": organization.city,
        "state": organization.state,
        "gstin": organization.gstin,
        "email": organization.email,
        "state_code": business_state_code(gstin=organization.gstin, state=organization.state),
    }
    return seller, buyer


def _tax_breakdown(payment: BillingPayment, seller: dict[str, Any], buyer: dict[str, Any]) -> None:
    """Prices include GST. With PaviqLabs' GSTIN configured, split the amount into taxable value
    and CGST+SGST (same state) or IGST (different states)."""
    rate = get_settings().BILLING_GST_RATE
    if not seller.get("gstin") or payment.amount <= 0 or rate <= 0:
        return
    taxable = (payment.amount * 100 / (100 + rate)).quantize(PAISA, rounding=ROUND_HALF_UP)
    split = split_tax(
        payment.amount - taxable,
        supply_type(seller_code=seller.get("state_code"), place_of_supply=buyer.get("state_code")),
    )
    payment.taxable_value = taxable
    payment.cgst, payment.sgst, payment.igst = split.cgst, split.sgst, split.igst


def _apply(subscription: Subscription, payment: BillingPayment, now: datetime) -> None:
    subscription.plan_id = payment.plan_id
    subscription.plan = payment.plan
    subscription.status = SubscriptionStatus.ACTIVE
    subscription.cycle = payment.cycle
    subscription.current_period_start = payment.period_start
    subscription.current_period_end = payment.period_end
    subscription.grace_ends_at = None
    subscription.reminders_sent = []
    payment.applied_at = now


def mark_paid(
    db: Session,
    payment: BillingPayment,
    *,
    provider_payment_id: str | None,
    now: datetime | None = None,
    actor_id: uuid.UUID | None = None,
) -> bool:
    """Grants the period this payment bought. Idempotent: returns False (and changes nothing)
    if it was already paid. Locks the payment and the subscription; the caller commits."""
    now = now or utc_now()
    # Lock the row alone (not the joined plan: FOR UPDATE can't cover an outer join).
    db.execute(select(BillingPayment.id).where(BillingPayment.id == payment.id).with_for_update())
    db.refresh(payment)
    if payment.status is BillingPaymentStatus.PAID:
        return False
    subscription = get_subscription(db, payment.organization_id, lock=True)
    db.refresh(subscription)
    organization = db.get(Organization, payment.organization_id)
    if organization is None:  # pragma: no cover (payments are deleted with their business)
        raise NotFoundError("We couldn't find this business.")

    start = now if payment.starts == "now" else _paid_until(db, subscription, now)
    payment.period_start = start
    payment.period_end = add_period(start, payment.cycle)
    payment.status = BillingPaymentStatus.PAID
    payment.provider_payment_id = provider_payment_id
    payment.paid_at = now
    payment.failure_reason = None
    seller, buyer = _snapshots(organization)
    payment.seller_snapshot, payment.buyer_snapshot = seller, buyer
    _tax_breakdown(payment, seller, buyer)
    if payment.amount > 0:
        payment.invoice_number = _next_invoice_number(db, now)
    if start <= now:
        _apply(subscription, payment, now)
    db.flush()

    record_activity(
        db,
        "subscription.paid",
        organization_id=payment.organization_id,
        user_id=actor_id,
        entity_type="billing_payment",
        entity_id=payment.id,
        details={
            "plan": payment.plan_name,
            "cycle": payment.cycle.value,
            "amount": str(payment.amount),
            "provider": payment.provider.value,
        },
    )
    notify_owners(db, payment.organization_id, "paid", payment_id=payment.id)
    logger.info(
        "billing_payment_paid",
        extra={"billing_payment_id": str(payment.id), "provider": payment.provider.value},
    )
    return True


def _confirm_with_provider(
    provider: PaymentProvider, payment: BillingPayment, provider_payment_id: str
) -> None:
    """Asks the provider whether the money really arrived for this order and amount, capturing
    an authorised payment if needed. Raises PaymentNotConfirmedError otherwise."""
    expected = int(payment.amount * 100)
    try:
        remote = provider.fetch_payment(provider_payment_id)
        if remote.order_id != payment.provider_order_id or remote.amount_paise != expected:
            raise PaymentNotConfirmedError()
        if remote.status == "authorized":
            remote = provider.capture(provider_payment_id, expected)
    except PaymentProviderError as exc:
        raise PaymentNotConfirmedError(str(exc)) from exc
    if remote.status != "captured":
        raise PaymentNotConfirmedError()


def notify_owners(
    db: Session, organization_id: uuid.UUID, kind: str, *, payment_id: uuid.UUID | None = None
) -> None:
    """Queues a billing email to the business's owners (sent by the worker)."""
    enqueue(
        db,
        "email.billing",
        {
            "organization_id": str(organization_id),
            "kind": kind,
            "payment_id": str(payment_id) if payment_id else None,
        },
        dedupe_key=f"billing:{organization_id}:{kind}:{payment_id or utc_now().date()}",
    )


def owner_emails(db: Session, organization_id: uuid.UUID) -> list[tuple[uuid.UUID, str, str]]:
    rows = db.scalars(
        select(OrganizationMember).where(
            OrganizationMember.organization_id == organization_id,
            OrganizationMember.role == Role.OWNER,
        )
    )
    return [
        (m.user.id, m.user.email, m.user.full_name)
        for m in rows
        if m.user.is_active and m.user.email_verified
    ]


# ---- lifecycle (worker) -------------------------------------------------------------------


def _move_to_starter(db: Session, subscription: Subscription, reason: str) -> None:
    starter = _starter(db)
    previous = subscription.plan.name
    subscription.plan_id = starter.id
    subscription.plan = starter
    subscription.status = SubscriptionStatus.ACTIVE
    subscription.cycle = None
    subscription.current_period_start = None
    subscription.current_period_end = None
    subscription.grace_ends_at = None
    subscription.reminders_sent = []
    record_activity(
        db,
        "subscription.moved_to_starter",
        organization_id=subscription.organization_id,
        entity_type="subscription",
        entity_id=subscription.id,
        details={"from": previous, "reason": reason},
    )
    notify_owners(db, subscription.organization_id, f"starter_{reason}")


def _remind(db: Session, subscription: Subscription, key: str) -> None:
    if key in (subscription.reminders_sent or []):
        return
    subscription.reminders_sent = [*(subscription.reminders_sent or []), key]
    notify_owners(db, subscription.organization_id, key)


def advance(db: Session, subscription: Subscription, now: datetime) -> None:
    """Moves one subscription along: starts queued periods, ends trials and periods, sends
    reminders. Safe to run any number of times. The caller holds the row lock and commits."""
    grace = timedelta(days=get_settings().BILLING_GRACE_DAYS)
    for payment in _queued(db, subscription.organization_id):
        if payment.period_start and payment.period_start <= now:
            _apply(subscription, payment, now)

    if subscription.status is SubscriptionStatus.TRIALING and subscription.trial_ends_at:
        if subscription.trial_ends_at <= now:
            _move_to_starter(db, subscription, "trial_ended")
        elif subscription.trial_ends_at - now <= timedelta(days=3):
            _remind(db, subscription, "trial_ending")
        return

    end = subscription.current_period_end
    if end is None or subscription.plan.is_free:
        return
    renewal_paid = bool(_queued(db, subscription.organization_id))
    if subscription.status is SubscriptionStatus.ACTIVE:
        if end <= now:
            if grace:
                subscription.status = SubscriptionStatus.PAST_DUE
                subscription.grace_ends_at = end + grace
                record_activity(
                    db,
                    "subscription.past_due",
                    organization_id=subscription.organization_id,
                    entity_type="subscription",
                    entity_id=subscription.id,
                    details={"plan": subscription.plan.name},
                )
                notify_owners(db, subscription.organization_id, "past_due")
            else:
                _move_to_starter(db, subscription, "period_ended")
        elif not renewal_paid and end - now <= timedelta(days=1):
            _remind(db, subscription, "renew_1d")
        elif not renewal_paid and end - now <= timedelta(days=7):
            _remind(db, subscription, "renew_7d")
    elif subscription.status is SubscriptionStatus.PAST_DUE and (
        subscription.grace_ends_at is None or subscription.grace_ends_at <= now
    ):
        _move_to_starter(db, subscription, "period_ended")


def run_lifecycle(db: Session, now: datetime) -> int:
    """Periodic task: every subscription that might need to move. Returns how many it checked."""
    soon = now + timedelta(days=7)
    due_queued = select(BillingPayment.organization_id).where(
        BillingPayment.status == BillingPaymentStatus.PAID,
        BillingPayment.applied_at.is_(None),
        BillingPayment.period_start <= now,
    )
    ids = list(
        db.scalars(
            select(Subscription.id).where(
                (Subscription.organization_id.in_(due_queued))
                | ((Subscription.status == SubscriptionStatus.TRIALING)
                   & (Subscription.trial_ends_at <= soon))
                | ((Subscription.status == SubscriptionStatus.ACTIVE)
                   & (Subscription.current_period_end <= soon))
                | (Subscription.status == SubscriptionStatus.PAST_DUE)
            )
        )
    )  # fmt: skip
    db.rollback()
    for subscription_id in ids:
        try:
            subscription = db.scalar(
                select(Subscription)
                .where(Subscription.id == subscription_id)
                .with_for_update(of=Subscription)
            )
            if subscription is not None:
                advance(db, subscription, now)
            db.commit()
        except Exception:  # one broken subscription must not stop the others
            db.rollback()
            logger.exception(
                "billing_lifecycle_failed", extra={"subscription_id": str(subscription_id)}
            )
    return len(ids)


# ---- webhook -------------------------------------------------------------------------------


class WebhookRejected(Exception):
    pass


def handle_payment_webhook(db: Session, body: bytes, signature: str | None) -> str:
    """Razorpay's signed event. Grants the period for payment.captured / order.paid (if the
    browser didn't already), records payment.failed. Unknown orders and events are ignored."""
    provider = get_payment_provider()
    if provider is None or not provider.verify_webhook(body, signature):
        raise WebhookRejected("bad signature")
    try:
        event = json.loads(body)
        kind = str(event.get("event", ""))
        entity = event["payload"]["payment"]["entity"]
        order_id, payment_id = entity.get("order_id"), str(entity["id"])
        amount_paise = int(entity.get("amount") or 0)
    except (ValueError, KeyError, TypeError) as exc:
        raise WebhookRejected("malformed") from exc
    if not order_id:
        return "ignored"
    payment = db.scalar(
        select(BillingPayment).where(
            BillingPayment.provider == BillingProvider(provider.name),
            BillingPayment.provider_order_id == order_id,
        )
    )
    if payment is None:
        return "ignored"
    if kind in ("payment.captured", "order.paid"):
        if amount_paise != int(payment.amount * 100):
            logger.warning(
                "billing_webhook_amount_mismatch", extra={"billing_payment_id": str(payment.id)}
            )
            return "ignored"
        applied = mark_paid(
            db, payment, provider_payment_id=payment_id, actor_id=payment.created_by_id
        )
        db.commit()
        return "paid" if applied else "already paid"
    if kind == "payment.failed" and payment.status is BillingPaymentStatus.CREATED:
        payment.status = BillingPaymentStatus.FAILED
        payment.failure_reason = str(entity.get("error_description") or "Payment failed")[:300]
        db.commit()
        return "failed"
    return "ignored"


# ---- the business's own billing screen -----------------------------------------------------


class BillingPaymentRepository(TenantRepository[BillingPayment]):
    model = BillingPayment


class BillingService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.payments = BillingPaymentRepository(db, ctx.organization.id)

    def summary(self, now: datetime | None = None) -> BillingSummaryOut:
        now = now or utc_now()
        subscription = get_subscription(self.db, self.ctx.organization.id)
        plans = available_plans(self.db)
        counts = usage(self.db, self.ctx.organization.id, now)
        settings = get_settings()
        return BillingSummaryOut(
            subscription=subscription_view(self.db, subscription),
            usage=UsageOut(
                members=counts.members,
                pending_invitations=counts.pending_invitations,
                max_members=subscription.plan.max_members,
                sales_this_month=counts.sales_this_month,
                max_sales_per_month=subscription.plan.max_sales_per_month,
            ),
            plans=[PlanOut.model_validate(p) for p in plans],
            quotes=[
                quote(self.db, subscription, plan, cycle, now).out()
                for plan in plans
                if not plan.is_free
                for cycle in BillingCycle
            ],
            payment_mode=payment_mode(),
            gst_invoices=bool(settings.BILLING_SELLER_GSTIN),
            support_email=settings.BILLING_SUPPORT_EMAIL,
        )

    def list_payments(self) -> list[BillingPaymentOut]:
        rows = self.db.scalars(
            self.payments.scoped()
            .where(BillingPayment.status != BillingPaymentStatus.CREATED)
            .order_by(BillingPayment.created_at.desc())
            .limit(100)
        )
        return [BillingPaymentOut.model_validate(p) for p in rows]

    def get_payment(self, payment_id: uuid.UUID) -> BillingPayment:
        payment = self.payments.get(payment_id)
        if payment is None:
            raise NotFoundError(
                "We couldn't find this billing record.", code="BILLING_PAYMENT_NOT_FOUND"
            )
        return payment

    def checkout(self, data: CheckoutIn) -> CheckoutOut:
        provider = get_payment_provider()
        if provider is None:
            raise ConflictError(
                "Online payment isn't available right now. Contact PaviqBiz support to pay by "
                "bank transfer.",
                code="PAYMENTS_DISABLED",
            )
        now = utc_now()
        plan = plan_by_code(self.db, data.plan_code)
        if plan is None:
            raise NotFoundError("We couldn't find this plan.", code="PLAN_NOT_FOUND")
        subscription = get_subscription(self.db, self.ctx.organization.id)
        q = quote(self.db, subscription, plan, data.cycle, now)
        if q.blocked_reason:
            raise ConflictError(q.blocked_reason, code="PLAN_CHANGE_NOT_ALLOWED")

        payment = self.db.scalar(
            self.payments.scoped().where(
                BillingPayment.status == BillingPaymentStatus.CREATED,
                BillingPayment.provider == BillingProvider(provider.name),
                BillingPayment.plan_id == plan.id,
                BillingPayment.cycle == data.cycle,
                BillingPayment.amount == q.amount,
                BillingPayment.starts == q.starts,
                BillingPayment.created_at > now - CHECKOUT_REUSE,
            ).order_by(BillingPayment.created_at.desc()).limit(1)
        )  # fmt: skip
        if payment is None:
            payment_id = uuid.uuid4()
            try:
                order_id = provider.create_order(
                    amount_paise=int(q.amount * 100),
                    receipt=f"pb_{payment_id.hex[:20]}",
                    notes={
                        "organization_id": str(self.ctx.organization.id),
                        "billing_payment_id": str(payment_id),
                        "plan": plan.code,
                        "cycle": data.cycle.value,
                    },
                )
            except PaymentProviderError as exc:
                raise ConflictError(str(exc), code="PAYMENT_PROVIDER_ERROR") from exc
            payment = self.payments.add(
                id=payment_id,
                plan_id=plan.id,
                plan_name=plan.name,
                cycle=data.cycle,
                status=BillingPaymentStatus.CREATED,
                provider=BillingProvider(provider.name),
                provider_order_id=order_id,
                list_price=q.list_price,
                credit=q.credit,
                amount=q.amount,
                starts=q.starts,
                created_by_id=self.ctx.user.id,
            )
            record_activity(
                self.db,
                "billing.checkout_started",
                organization_id=self.ctx.organization.id,
                user_id=self.ctx.user.id,
                entity_type="billing_payment",
                entity_id=payment.id,
                details={"plan": plan.name, "cycle": data.cycle.value, "amount": str(q.amount)},
                ip_address=self.ctx.client.ip_address,
            )
            self.db.commit()
        return CheckoutOut(
            payment_id=payment.id,
            provider="razorpay" if provider.name == "RAZORPAY" else "fake",
            key_id=provider.key_id,
            order_id=payment.provider_order_id or "",
            amount=payment.amount,
            amount_paise=int(payment.amount * 100),
            plan_name=payment.plan_name,
            cycle=payment.cycle,
            starts=payment.starts,
            business_name=self.ctx.organization.name,
            prefill_name=self.ctx.user.full_name,
            prefill_email=self.ctx.user.email,
        )

    def verify(self, payment_id: uuid.UUID, data: VerifyIn) -> PaymentResultOut:
        """The browser reports a completed Checkout. Trust nothing it says until the signature
        and Razorpay's own record agree."""
        payment = self.get_payment(payment_id)
        if payment.status is not BillingPaymentStatus.PAID:
            provider = get_payment_provider()
            if (
                provider is None
                or payment.provider is not BillingProvider(provider.name)
                or not payment.provider_order_id
                or not provider.verify_checkout(
                    order_id=payment.provider_order_id,
                    payment_id=data.provider_payment_id,
                    signature=data.signature,
                )
            ):
                logger.warning(
                    "billing_signature_mismatch", extra={"billing_payment_id": str(payment.id)}
                )
                raise PaymentNotConfirmedError()
            _confirm_with_provider(provider, payment, data.provider_payment_id)
            mark_paid(
                self.db, payment, provider_payment_id=data.provider_payment_id,
                actor_id=self.ctx.user.id,
            )  # fmt: skip
            self.db.commit()
        subscription = get_subscription(self.db, self.ctx.organization.id)
        return PaymentResultOut(
            payment=BillingPaymentOut.model_validate(payment),
            subscription=subscription_view(self.db, subscription),
        )

    def report_failure(self, payment_id: uuid.UUID, reason: str | None) -> BillingPaymentOut:
        """Checkout closed with an error (card declined, UPI timed out...). Kept for the record;
        if Razorpay later confirms the payment after all, the webhook still marks it paid."""
        payment = self.get_payment(payment_id)
        if payment.status is BillingPaymentStatus.CREATED:
            payment.status = BillingPaymentStatus.FAILED
            payment.failure_reason = (reason or "Payment didn't go through")[:300]
            self.db.commit()
        return BillingPaymentOut.model_validate(payment)
