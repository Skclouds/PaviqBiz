"""What each kind of job does. A handler gets its own database session and the job's payload.

Handlers re-check the current state before acting (the task may be done, the invitation used,
the person removed from the business) so a late job never sends something stale. Raising
`RetryLater` (or any exception) makes the queue try again later; returning means done.
"""

import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.jobs.queue import RetryLater
from app.mail import templates
from app.mail.service import deliver
from app.models.email_message import EmailStatus
from app.models.organization import Organization
from app.models.task import OPEN_STATUSES, Task
from app.repositories.organization_repository import MembershipRepository
from app.repositories.user_repository import UserRepository
from app.services.account_service import AccountService
from app.services.invitation_service import InvitationService
from app.services.messaging_service import send_message_job
from app.services.notification_service import task_link
from app.utils.dates import format_date_short

Handler = Callable[[Session, dict[str, Any]], None]


def _uuid(payload: dict[str, Any], key: str) -> uuid.UUID:
    return uuid.UUID(str(payload[key]))


def _sent(status: EmailStatus | None) -> None:
    if status is EmailStatus.FAILED:
        raise RetryLater("Email provider didn't accept the message")


def task_reminder_email(db: Session, payload: dict[str, Any]) -> None:
    task = db.get(Task, _uuid(payload, "task_id"))
    organization = db.get(Organization, _uuid(payload, "organization_id"))
    user = UserRepository(db).get(_uuid(payload, "user_id"))
    if task is None or organization is None or user is None:
        return  # deleted since: nothing to remind about
    if task.status not in OPEN_STATUSES or not user.is_active or not user.email_verified:
        return  # done already, or we can't email them (unconfirmed addresses aren't emailed)
    if not MembershipRepository(db).get_membership(
        organization_id=organization.id, user_id=user.id
    ):
        return  # no longer in this business
    rendered = templates.task_reminder(
        full_name=user.full_name,
        title=task.title,
        business=organization.name,
        due=format_date_short(task.due_date) if task.due_date else None,
        link=f"{get_settings().app_url}{task_link(task.id)}",
    )
    _sent(deliver(db, rendered, to=user.email, user_id=user.id, organization_id=organization.id))


def verification_email(db: Session, payload: dict[str, Any]) -> None:
    user = UserRepository(db).get(_uuid(payload, "user_id"))
    if user is None or not user.is_active or user.email_verified:
        return  # confirmed in the meantime
    _sent(AccountService(db).send_verification(user, retry=False))


def reset_password_email(db: Session, payload: dict[str, Any]) -> None:
    user = UserRepository(db).get(_uuid(payload, "user_id"))
    if user is None or not user.is_active:
        return
    _sent(AccountService(db).send_reset_link(user, retry=False))


def password_changed_email(db: Session, payload: dict[str, Any]) -> None:
    user = UserRepository(db).get(_uuid(payload, "user_id"))
    if user is None:
        return
    _sent(AccountService(db).notify_password_changed(user))


def billing_email(db: Session, payload: dict[str, Any]) -> None:
    """Plan and billing notices (Phase 19) to every owner with a confirmed email. Re-reads the
    subscription so a reminder that's no longer true (renewed meanwhile) isn't sent."""
    from zoneinfo import ZoneInfo

    from app.billing.entitlements import get_subscription
    from app.models.billing import BillingPayment, SubscriptionStatus
    from app.services.billing_service import owner_emails
    from app.utils.reminders import inr

    organization = db.get(Organization, _uuid(payload, "organization_id"))
    if organization is None:
        return
    kind = str(payload["kind"])
    subscription = get_subscription(db, organization.id)
    zone = ZoneInfo(get_settings().BUSINESS_TIMEZONE)

    def day(value: Any) -> str:
        return format_date_short(value.astimezone(zone).date()) if value else ""

    facts = {"plan": subscription.plan.name}
    if kind == "paid":
        payment = db.get(BillingPayment, _uuid(payload, "payment_id"))
        if payment is None:
            return
        facts.update(
            plan=payment.plan_name,
            amount=inr(payment.amount),
            cycle="yearly" if payment.cycle == "YEARLY" else "monthly",
            date=day(payment.period_end),
            invoice=payment.invoice_number or "",
        )
    elif kind == "trial_ending":
        if subscription.status is not SubscriptionStatus.TRIALING:
            return
        facts["date"] = day(subscription.trial_ends_at)
    elif kind in ("renew_7d", "renew_1d"):
        if subscription.status is not SubscriptionStatus.ACTIVE:
            return
        facts["date"] = day(subscription.current_period_end)
    elif kind == "past_due":
        if subscription.status is not SubscriptionStatus.PAST_DUE:
            return
        facts["date"] = day(subscription.grace_ends_at)
    link = f"{get_settings().app_url}/settings?tab=billing"
    failed = False
    for user_id, email, full_name in owner_emails(db, organization.id):
        rendered = templates.billing_notice(
            full_name=full_name, business=organization.name, kind=kind, facts=facts, link=link
        )
        status = deliver(db, rendered, to=email, user_id=user_id, organization_id=organization.id)
        failed = failed or status is EmailStatus.FAILED
    if failed:
        raise RetryLater("Email provider didn't accept a billing email")


def invitation_email(db: Session, payload: dict[str, Any]) -> None:
    _sent(InvitationService(db).resend_from_worker(_uuid(payload, "invitation_id")))


HANDLERS: dict[str, Handler] = {
    "email.task_reminder": task_reminder_email,
    "email.verify": verification_email,
    "email.reset_password": reset_password_email,
    "email.password_changed": password_changed_email,
    "email.invitation": invitation_email,
    "email.billing": billing_email,  # Phase 19: payment received, renewal reminders, plan moves
    "message.send": send_message_job,  # Phase 17: a customer message (WhatsApp / email)
}
