"""Platform admin console (Phase 19): businesses, subscriptions, plans and the staff audit log.

Every change is written to `platform_audit_logs` (who, what, which business, from where) and,
where it affects a business, to that business's own activity log as "PaviqBiz support", so the
owner can see it. Nothing here reads a business's customers, products, sales or payments.
"""

import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from app.billing.entitlements import get_subscription, month_start_utc, usage
from app.billing.plans import STARTER_CODE
from app.core.exceptions import ConflictError, NotFoundError
from app.core.permissions import Role
from app.models.base import utc_now
from app.models.billing import (
    BillingPayment,
    BillingPaymentStatus,
    BillingProvider,
    Plan,
    Subscription,
    SubscriptionStatus,
)
from app.models.organization import Organization, OrganizationMember
from app.models.platform import PlatformAuditLog
from app.models.user import User
from app.repositories.base import escape_like
from app.schemas.admin import (
    AdminPlanOut,
    AuditEntryOut,
    BusinessDetailOut,
    BusinessRowOut,
    ExtendTrialIn,
    ManualPaymentIn,
    OwnerOut,
    PlanUpdateIn,
    PlatformOverviewOut,
)
from app.schemas.billing import BillingPaymentOut, PlanOut, UsageOut
from app.services.activity_service import record_activity
from app.services.billing_service import mark_paid, plan_by_code, quote, subscription_view
from app.services.context import PlatformContext


class AdminService:
    def __init__(self, db: Session, ctx: PlatformContext) -> None:
        self.db = db
        self.ctx = ctx

    # ---- audit -------------------------------------------------------------------------

    def _audit(
        self,
        action: str,
        organization_id: uuid.UUID | None = None,
        details: dict[str, Any] | None = None,
        *,
        tenant_action: str | None = None,
    ) -> None:
        self.db.add(
            PlatformAuditLog(
                admin_user_id=self.ctx.user.id,
                organization_id=organization_id,
                action=action,
                details=details,
                ip_address=self.ctx.client.ip_address,
            )
        )
        if tenant_action and organization_id:
            # In the business's own activity log, without naming the staff member.
            record_activity(
                self.db,
                tenant_action,
                organization_id=organization_id,
                entity_type="subscription",
                details={**(details or {}), "by": "PaviqBiz support"},
            )

    def audit_log(
        self, *, organization_id: uuid.UUID | None, limit: int = 100
    ) -> list[AuditEntryOut]:
        stmt = (
            select(PlatformAuditLog, User.full_name, Organization.name)
            .outerjoin(User, User.id == PlatformAuditLog.admin_user_id)
            .outerjoin(Organization, Organization.id == PlatformAuditLog.organization_id)
            .order_by(PlatformAuditLog.created_at.desc())
            .limit(limit)
        )
        if organization_id:
            stmt = stmt.where(PlatformAuditLog.organization_id == organization_id)
        return [
            AuditEntryOut(
                id=entry.id,
                action=entry.action,
                admin_name=admin_name,
                organization_id=entry.organization_id,
                organization_name=org_name,
                details=entry.details,
                ip_address=entry.ip_address,
                created_at=entry.created_at,
            )
            for entry, admin_name, org_name in self.db.execute(stmt)
        ]

    # ---- overview and businesses ----------------------------------------------------------

    def overview(self, now: datetime | None = None) -> PlatformOverviewOut:
        now = now or utc_now()

        def count(*where: Any) -> int:
            return self.db.scalar(
                select(func.count()).select_from(Subscription).join(Plan).where(*where)
            ) or 0  # fmt: skip

        return PlatformOverviewOut(
            businesses=self.db.scalar(select(func.count()).select_from(Organization)) or 0,
            trialing=count(Subscription.status == SubscriptionStatus.TRIALING),
            paying=count(
                Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]),
                Plan.code != STARTER_CODE,
            ),
            past_due=count(Subscription.status == SubscriptionStatus.PAST_DUE),
            suspended=self.db.scalar(
                select(func.count()).select_from(Organization).where(
                    Organization.suspended_at.is_not(None)
                )
            ) or 0,
            revenue_this_month=self.db.scalar(
                select(func.coalesce(func.sum(BillingPayment.amount), 0)).where(
                    BillingPayment.status == BillingPaymentStatus.PAID,
                    BillingPayment.paid_at >= month_start_utc(now),
                )
            ) or Decimal("0"),
        )  # fmt: skip

    def _owner_subquery(self) -> Any:
        """The earliest owner of each business (for the list's owner column)."""
        return (
            select(
                OrganizationMember.organization_id,
                User.full_name,
                User.email,
                func.row_number()
                .over(
                    partition_by=OrganizationMember.organization_id,
                    order_by=OrganizationMember.created_at,
                )
                .label("rank"),
            )
            .join(User, User.id == OrganizationMember.user_id)
            .where(OrganizationMember.role == Role.OWNER)
            .subquery()
        )

    def list_businesses(
        self, *, search: str | None, status: str | None, page: int, page_size: int
    ) -> tuple[list[BusinessRowOut], int]:
        owner = self._owner_subquery()
        members = (
            select(OrganizationMember.organization_id, func.count().label("members"))
            .group_by(OrganizationMember.organization_id)
            .subquery()
        )
        stmt: Select[Any] = (
            select(Organization, Subscription, Plan, owner.c.full_name, owner.c.email,
                   func.coalesce(members.c.members, 0))
            .join(Subscription, Subscription.organization_id == Organization.id)
            .join(Plan, Plan.id == Subscription.plan_id)
            .outerjoin(owner, (owner.c.organization_id == Organization.id) & (owner.c.rank == 1))
            .outerjoin(members, members.c.organization_id == Organization.id)
            .order_by(Organization.created_at.desc())
        )  # fmt: skip
        if search:
            pattern = f"%{escape_like(search.strip())}%"
            stmt = stmt.where(
                or_(
                    Organization.name.ilike(pattern, escape="\\"),
                    owner.c.email.ilike(pattern, escape="\\"),
                    Organization.gstin.ilike(pattern, escape="\\"),
                )
            )
        if status == "SUSPENDED":
            stmt = stmt.where(Organization.suspended_at.is_not(None))
        elif status is not None and status in {s.value for s in SubscriptionStatus}:
            stmt = stmt.where(Subscription.status == SubscriptionStatus(status))
        total = self.db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
        rows = self.db.execute(stmt.offset((page - 1) * page_size).limit(page_size))
        return [
            BusinessRowOut(
                id=org.id,
                name=org.name,
                city=org.city,
                state=org.state,
                created_at=org.created_at,
                owner_name=owner_name,
                owner_email=owner_email,
                members=member_count,
                plan_code=plan.code,
                plan_name=plan.name,
                status=sub.status,
                trial_ends_at=sub.trial_ends_at,
                current_period_end=sub.current_period_end,
                suspended=org.suspended_at is not None,
            )
            for org, sub, plan, owner_name, owner_email, member_count in rows
        ], total or 0

    def _organization(self, organization_id: uuid.UUID) -> Organization:
        organization = self.db.get(Organization, organization_id)
        if organization is None:
            raise NotFoundError("We couldn't find this business.", code="ORGANIZATION_NOT_FOUND")
        return organization

    def business(self, organization_id: uuid.UUID) -> BusinessDetailOut:
        organization = self._organization(organization_id)
        subscription = get_subscription(self.db, organization.id)
        counts = usage(self.db, organization.id)
        owners = self.db.scalars(
            select(User)
            .join(OrganizationMember, OrganizationMember.user_id == User.id)
            .where(
                OrganizationMember.organization_id == organization.id,
                OrganizationMember.role == Role.OWNER,
            )
            .order_by(OrganizationMember.created_at)
        )
        payments = list(
            self.db.scalars(
                select(BillingPayment)
                .where(
                    BillingPayment.organization_id == organization.id,
                    BillingPayment.status != BillingPaymentStatus.CREATED,
                )
                .order_by(BillingPayment.created_at.desc())
                .limit(100)
            )
        )
        return BusinessDetailOut(
            id=organization.id,
            name=organization.name,
            business_type=organization.business_type,
            phone=organization.phone,
            email=organization.email,
            city=organization.city,
            state=organization.state,
            gstin=organization.gstin,
            created_at=organization.created_at,
            suspended_at=organization.suspended_at,
            suspension_reason=organization.suspension_reason,
            owners=[
                OwnerOut(full_name=u.full_name, email=u.email, email_verified=u.email_verified)
                for u in owners
            ],
            subscription=subscription_view(self.db, subscription),
            usage=UsageOut(
                members=counts.members,
                pending_invitations=counts.pending_invitations,
                max_members=subscription.plan.max_members,
                sales_this_month=counts.sales_this_month,
                max_sales_per_month=subscription.plan.max_sales_per_month,
            ),
            payments=[BillingPaymentOut.model_validate(p) for p in payments],
            total_paid=sum(
                (p.amount for p in payments if p.status is BillingPaymentStatus.PAID),
                Decimal("0"),
            ),
        )

    # ---- subscription actions -------------------------------------------------------------

    def extend_trial(self, organization_id: uuid.UUID, data: ExtendTrialIn) -> BusinessDetailOut:
        organization = self._organization(organization_id)
        subscription = get_subscription(self.db, organization.id, lock=True)
        if subscription.status is not SubscriptionStatus.TRIALING or not subscription.trial_ends_at:
            raise ConflictError(
                "Only a running trial can be extended. Record a complimentary period instead.",
                code="NOT_TRIALING",
            )
        before = subscription.trial_ends_at
        subscription.trial_ends_at = max(before, utc_now()) + timedelta(days=data.days)
        subscription.reminders_sent = []
        self._audit(
            "subscription.trial_extended",
            organization.id,
            {
                "days": data.days,
                "note": data.note,
                "trial_ends_at": subscription.trial_ends_at.isoformat(),
            },
            tenant_action="subscription.trial_extended",
        )
        self.db.commit()
        return self.business(organization.id)

    def record_payment(
        self, organization_id: uuid.UUID, data: ManualPaymentIn
    ) -> BusinessDetailOut:
        organization = self._organization(organization_id)
        plan = plan_by_code(self.db, data.plan_code)
        if plan is None or plan.is_free:
            raise NotFoundError("Choose a paid plan.", code="PLAN_NOT_FOUND")
        subscription = get_subscription(self.db, organization.id, lock=True)
        now = utc_now()
        q = quote(self.db, subscription, plan, data.cycle, now)
        if q.blocked_reason and "already paid" in q.blocked_reason:
            raise ConflictError(q.blocked_reason, code="PLAN_CHANGE_NOT_ALLOWED")
        payment = BillingPayment(
            organization_id=organization.id,
            plan_id=plan.id,
            plan=plan,
            plan_name=plan.name,
            cycle=data.cycle,
            status=BillingPaymentStatus.CREATED,
            provider=BillingProvider.MANUAL,
            list_price=plan.price(data.cycle),
            credit=Decimal("0"),
            amount=data.amount,
            # Staff decide the amount, so no unused-days credit: same plan follows the current
            # period, a different plan starts today.
            starts="after" if q.starts == "after" and plan.id == subscription.plan_id else "now",
            reference=data.reference,
            note=data.note,
            created_by_id=self.ctx.user.id,
        )
        self.db.add(payment)
        self.db.flush()
        mark_paid(self.db, payment, provider_payment_id=None, now=now, actor_id=None)
        self._audit(
            "subscription.payment_recorded",
            organization.id,
            {
                "plan": plan.name,
                "cycle": data.cycle.value,
                "amount": str(data.amount),
                "reference": data.reference,
                "note": data.note,
                "complimentary": data.amount == 0,
            },
        )
        self.db.commit()
        return self.business(organization.id)

    def suspend(self, organization_id: uuid.UUID, reason: str) -> BusinessDetailOut:
        organization = self._organization(organization_id)
        if organization.suspended_at is not None:
            raise ConflictError("This business is already suspended.", code="ALREADY_SUSPENDED")
        organization.suspended_at = utc_now()
        organization.suspension_reason = reason
        self._audit(
            "business.suspended", organization.id, {"reason": reason},
            tenant_action="business.suspended",
        )  # fmt: skip
        self.db.commit()
        return self.business(organization.id)

    def unsuspend(self, organization_id: uuid.UUID, note: str) -> BusinessDetailOut:
        organization = self._organization(organization_id)
        if organization.suspended_at is None:
            raise ConflictError("This business isn't suspended.", code="NOT_SUSPENDED")
        organization.suspended_at = None
        organization.suspension_reason = None
        self._audit(
            "business.unsuspended", organization.id, {"note": note},
            tenant_action="business.unsuspended",
        )  # fmt: skip
        self.db.commit()
        return self.business(organization.id)

    # ---- plans -----------------------------------------------------------------------------

    def plans(self) -> list[AdminPlanOut]:
        counts = dict(
            self.db.execute(
                select(Subscription.plan_id, func.count()).group_by(Subscription.plan_id)
            ).all()
        )
        plans = self.db.scalars(select(Plan).order_by(Plan.sort_order))
        return [
            AdminPlanOut(**PlanOut.model_validate(p).model_dump(), businesses=counts.get(p.id, 0))
            for p in plans
        ]

    def update_plan(self, plan_id: uuid.UUID, data: PlanUpdateIn) -> list[AdminPlanOut]:
        plan = self.db.get(Plan, plan_id, with_for_update=True)
        if plan is None:
            raise NotFoundError("We couldn't find this plan.", code="PLAN_NOT_FOUND")
        changes = data.model_dump(exclude_unset=True, exclude={"note"})
        if plan.code == STARTER_CODE:
            if changes.get("is_available") is False:
                raise ConflictError(
                    "Starter is where businesses go when a plan ends; it can't be withdrawn.",
                    code="STARTER_REQUIRED",
                )
            if any(changes.get(k) for k in ("price_monthly", "price_yearly")):
                raise ConflictError("Starter must stay free.", code="STARTER_REQUIRED")
        elif (
            changes.get("price_monthly", plan.price_monthly) <= 0
            or changes.get("price_yearly", plan.price_yearly) <= 0
        ):
            raise ConflictError("Paid plans need a price above ₹0.", code="PRICE_REQUIRED")
        before = {k: _plain(getattr(plan, k)) for k in changes}
        for key, value in changes.items():
            setattr(plan, key, [f.value for f in value] if key == "features" else value)
        self._audit(
            "plan.updated",
            None,
            {
                "plan": plan.code,
                "before": before,
                "after": {k: _plain(getattr(plan, k)) for k in changes},
                "note": data.note,
            },
        )
        self.db.commit()
        return self.plans()


def _plain(value: Any) -> Any:
    return f"{value:.2f}" if isinstance(value, Decimal) else value
