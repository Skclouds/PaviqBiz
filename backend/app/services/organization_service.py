"""Businesses (organizations) and their members."""

import uuid

from sqlalchemy.orm import Session

from app.billing.entitlements import check_member_limit
from app.core.exceptions import ConflictError, NotFoundError
from app.core.permissions import Role
from app.models.organization import Organization, OrganizationMember
from app.repositories.activity_log_repository import ActivityLogRepository
from app.repositories.organization_repository import MembershipRepository, OrganizationRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.user_repository import UserRepository
from app.schemas.organization import (
    ActivityOut,
    MemberCreate,
    MemberOut,
    OrganizationCreate,
    OrganizationUpdate,
)
from app.services.activity_service import activity_views, record_activity
from app.services.billing_service import start_trial
from app.services.context import AuthContext, TenantContext
from app.services.expense_service import seed_default_categories


def member_view(member: OrganizationMember) -> MemberOut:
    return MemberOut(
        id=member.id,
        user_id=member.user_id,
        full_name=member.user.full_name,
        email=member.user.email,
        role=member.role,
        joined_at=member.created_at,
    )


class OrganizationService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.organizations = OrganizationRepository(db)
        self.memberships = MembershipRepository(db)

    def create(self, ctx: AuthContext, data: OrganizationCreate) -> Organization:
        """Onboarding: create a business; the creator becomes its OWNER and switches into it."""
        organization = self.organizations.add(**data.model_dump())
        self.memberships.add(organization_id=organization.id, user_id=ctx.user.id, role=Role.OWNER)
        seed_default_categories(self.db, organization.id)
        start_trial(self.db, organization.id)  # Phase 19: a free trial of a paid plan
        ctx.session.organization_id = organization.id
        record_activity(
            self.db,
            "organization.created",
            organization_id=organization.id,
            user_id=ctx.user.id,
            entity_type="organization",
            entity_id=organization.id,
            ip_address=ctx.client.ip_address,
        )
        self.db.commit()
        return organization

    def update(self, ctx: TenantContext, data: OrganizationUpdate) -> Organization:
        changes = data.model_dump(exclude_unset=True)
        organization = self.organizations.update(ctx.organization, changes)
        record_activity(
            self.db,
            "organization.updated",
            organization_id=organization.id,
            user_id=ctx.user.id,
            entity_type="organization",
            entity_id=organization.id,
            details={"fields": sorted(changes)},  # field names only, not values
            ip_address=ctx.client.ip_address,
        )
        self.db.commit()
        return organization

    # ---- members ------------------------------------------------------------------------

    def list_members(self, ctx: TenantContext) -> list[MemberOut]:
        return [member_view(m) for m in self.memberships.list_members(ctx.organization.id)]

    def add_member(self, ctx: TenantContext, data: MemberCreate) -> MemberOut:
        user = UserRepository(self.db).get_by_email(data.email)
        if user is None:
            raise NotFoundError(
                "No PaviqBiz account uses this email. Ask them to sign up first, then add them.",
                code="USER_NOT_FOUND",
            )
        if self.memberships.get_membership(organization_id=ctx.organization.id, user_id=user.id):
            raise ConflictError("This person is already a member.", code="ALREADY_A_MEMBER")
        check_member_limit(self.db, ctx.organization.id)

        member = self.memberships.add(
            organization_id=ctx.organization.id, user_id=user.id, role=data.role
        )
        record_activity(
            self.db,
            "member.added",
            organization_id=ctx.organization.id,
            user_id=ctx.user.id,
            entity_type="organization_member",
            entity_id=member.id,
            details={"role": data.role.value},
            ip_address=ctx.client.ip_address,
        )
        self.db.commit()
        self.db.refresh(member)
        return member_view(member)

    def change_role(self, ctx: TenantContext, member_id: uuid.UUID, role: Role) -> MemberOut:
        member = self._get_member(ctx, member_id)
        if member.role == role:
            return member_view(member)
        self._ensure_not_last_owner(ctx, member)

        previous = member.role
        member.role = role
        record_activity(
            self.db,
            "member.role_changed",
            organization_id=ctx.organization.id,
            user_id=ctx.user.id,
            entity_type="organization_member",
            entity_id=member.id,
            details={"from": previous.value, "to": role.value},
            ip_address=ctx.client.ip_address,
        )
        self.db.commit()
        return member_view(member)

    def remove_member(self, ctx: TenantContext, member_id: uuid.UUID) -> None:
        member = self._get_member(ctx, member_id)
        self._ensure_not_last_owner(ctx, member)

        removed_user_id = member.user_id
        self.memberships.delete(member)
        # Their open sessions stop pointing at this business immediately.
        SessionRepository(self.db).clear_organization_for_user(
            user_id=removed_user_id, organization_id=ctx.organization.id
        )
        record_activity(
            self.db,
            "member.removed",
            organization_id=ctx.organization.id,
            user_id=ctx.user.id,
            entity_type="organization_member",
            entity_id=member_id,
            details={"removed_user_id": str(removed_user_id)},
            ip_address=ctx.client.ip_address,
        )
        self.db.commit()

    def recent_activity(self, ctx: TenantContext, limit: int = 50) -> list[ActivityOut]:
        rows = ActivityLogRepository(self.db).list_for_organization(ctx.organization.id, limit)
        return activity_views(rows)

    # ---- helpers ------------------------------------------------------------------------

    def _get_member(self, ctx: TenantContext, member_id: uuid.UUID) -> OrganizationMember:
        member = self.memberships.get_member(
            organization_id=ctx.organization.id, member_id=member_id
        )
        if member is None:
            raise NotFoundError("Member not found", code="MEMBER_NOT_FOUND")
        return member

    def _ensure_not_last_owner(self, ctx: TenantContext, member: OrganizationMember) -> None:
        if member.role == Role.OWNER and self.memberships.count_owners(ctx.organization.id) <= 1:
            raise ConflictError(
                "A business needs at least one owner. Make someone else an owner first.",
                code="LAST_OWNER",
            )
