import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.permissions import Role
from app.models.organization import Organization, OrganizationMember
from app.models.user import User


class OrganizationRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get(self, organization_id: uuid.UUID) -> Organization | None:
        return self.db.get(Organization, organization_id)

    def add(self, **fields: Any) -> Organization:
        organization = Organization(**fields)
        self.db.add(organization)
        self.db.flush()
        return organization

    def update(self, organization: Organization, fields: dict[str, Any]) -> Organization:
        for key, value in fields.items():
            setattr(organization, key, value)
        self.db.flush()
        return organization


class MembershipRepository:
    """Every lookup that returns a member of an organization requires that organization's id."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_membership(
        self, *, organization_id: uuid.UUID, user_id: uuid.UUID
    ) -> OrganizationMember | None:
        return self.db.scalar(
            select(OrganizationMember).where(
                OrganizationMember.organization_id == organization_id,
                OrganizationMember.user_id == user_id,
            )
        )

    def get_member(
        self, *, organization_id: uuid.UUID, member_id: uuid.UUID
    ) -> OrganizationMember | None:
        return self.db.scalar(
            select(OrganizationMember).where(
                OrganizationMember.organization_id == organization_id,
                OrganizationMember.id == member_id,
            )
        )

    def list_members(self, organization_id: uuid.UUID) -> list[OrganizationMember]:
        stmt = (
            select(OrganizationMember)
            .join(User, User.id == OrganizationMember.user_id)
            .where(OrganizationMember.organization_id == organization_id)
            .order_by(OrganizationMember.created_at)
        )
        return list(self.db.scalars(stmt).unique())

    def list_for_user(self, user_id: uuid.UUID) -> list[OrganizationMember]:
        stmt = (
            select(OrganizationMember)
            .join(Organization, Organization.id == OrganizationMember.organization_id)
            .where(OrganizationMember.user_id == user_id)
            .order_by(Organization.name)
        )
        return list(self.db.scalars(stmt).unique())

    def count_owners(self, organization_id: uuid.UUID) -> int:
        return (
            self.db.scalar(
                select(func.count())
                .select_from(OrganizationMember)
                .where(
                    OrganizationMember.organization_id == organization_id,
                    OrganizationMember.role == Role.OWNER,
                )
            )
            or 0
        )

    def add(
        self, *, organization_id: uuid.UUID, user_id: uuid.UUID, role: Role
    ) -> OrganizationMember:
        member = OrganizationMember(organization_id=organization_id, user_id=user_id, role=role)
        self.db.add(member)
        self.db.flush()
        return member

    def delete(self, member: OrganizationMember) -> None:
        self.db.delete(member)
        self.db.flush()
