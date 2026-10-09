"""Businesses and team members.

`/organizations/current/...` always means the business in the caller's server-side session; the
client never names which organization to act on (except when switching, which verifies membership).
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import CurrentAuth, DbSession, require_permission
from app.core.permissions import Permission
from app.repositories.organization_repository import MembershipRepository
from app.schemas.auth import MembershipOut
from app.schemas.common import ApiResponse
from app.schemas.invitation import InvitationCreate, InvitationOut
from app.schemas.organization import (
    ActivityOut,
    MemberCreate,
    MemberOut,
    MemberUpdate,
    OrganizationCreate,
    OrganizationOut,
    OrganizationUpdate,
)
from app.services.context import TenantContext
from app.services.invitation_service import InvitationService
from app.services.organization_service import OrganizationService

router = APIRouter(prefix="/organizations", tags=["organizations"])

CanViewOrganization = Annotated[
    TenantContext, Depends(require_permission(Permission.ORGANIZATION_VIEW))
]
CanUpdateOrganization = Annotated[
    TenantContext, Depends(require_permission(Permission.ORGANIZATION_UPDATE))
]
CanViewMembers = Annotated[TenantContext, Depends(require_permission(Permission.MEMBERS_VIEW))]
CanManageMembers = Annotated[TenantContext, Depends(require_permission(Permission.MEMBERS_MANAGE))]
CanViewActivity = Annotated[TenantContext, Depends(require_permission(Permission.ACTIVITY_VIEW))]


@router.get("", response_model=ApiResponse[list[MembershipOut]])
def list_my_organizations(ctx: CurrentAuth, db: DbSession) -> ApiResponse[list[MembershipOut]]:
    memberships = MembershipRepository(db).list_for_user(ctx.user.id)
    return ApiResponse(
        data=[
            MembershipOut(
                organization_id=m.organization_id,
                organization_name=m.organization.name,
                role=m.role,
            )
            for m in memberships
        ]
    )


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[OrganizationOut])
def create_organization(
    data: OrganizationCreate, ctx: CurrentAuth, db: DbSession
) -> ApiResponse[OrganizationOut]:
    organization = OrganizationService(db).create(ctx, data)
    return ApiResponse(
        data=OrganizationOut.model_validate(organization), message="Business created"
    )


@router.get("/current", response_model=ApiResponse[OrganizationOut])
def get_current_organization(ctx: CanViewOrganization) -> ApiResponse[OrganizationOut]:
    return ApiResponse(data=OrganizationOut.model_validate(ctx.organization))


@router.patch("/current", response_model=ApiResponse[OrganizationOut])
def update_current_organization(
    data: OrganizationUpdate, ctx: CanUpdateOrganization, db: DbSession
) -> ApiResponse[OrganizationOut]:
    organization = OrganizationService(db).update(ctx, data)
    return ApiResponse(
        data=OrganizationOut.model_validate(organization), message="Business details saved"
    )


@router.get("/current/members", response_model=ApiResponse[list[MemberOut]])
def list_members(ctx: CanViewMembers, db: DbSession) -> ApiResponse[list[MemberOut]]:
    return ApiResponse(data=OrganizationService(db).list_members(ctx))


@router.post(
    "/current/members", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[MemberOut]
)
def add_member(data: MemberCreate, ctx: CanManageMembers, db: DbSession) -> ApiResponse[MemberOut]:
    member = OrganizationService(db).add_member(ctx, data)
    return ApiResponse(data=member, message=f"{member.full_name} added to the team")


@router.patch("/current/members/{member_id}", response_model=ApiResponse[MemberOut])
def change_member_role(
    member_id: uuid.UUID, data: MemberUpdate, ctx: CanManageMembers, db: DbSession
) -> ApiResponse[MemberOut]:
    member = OrganizationService(db).change_role(ctx, member_id, data.role)
    return ApiResponse(data=member, message="Role updated")


@router.delete("/current/members/{member_id}", response_model=ApiResponse[None])
def remove_member(member_id: uuid.UUID, ctx: CanManageMembers, db: DbSession) -> ApiResponse[None]:
    OrganizationService(db).remove_member(ctx, member_id)
    return ApiResponse(data=None, message="Member removed")


@router.get("/current/activity", response_model=ApiResponse[list[ActivityOut]])
def recent_activity(
    ctx: CanViewActivity,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> ApiResponse[list[ActivityOut]]:
    return ApiResponse(data=OrganizationService(db).recent_activity(ctx, limit))


# ---- invitations (Phase 13) -----------------------------------------------------------------


@router.get("/current/invitations", response_model=ApiResponse[list[InvitationOut]])
def list_invitations(ctx: CanManageMembers, db: DbSession) -> ApiResponse[list[InvitationOut]]:
    """Invitations not yet accepted or revoked, newest first (expired ones can be resent)."""
    return ApiResponse(data=InvitationService(db).list_open(ctx))


@router.post(
    "/current/invitations",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[InvitationOut],
)
def create_invitation(
    data: InvitationCreate, ctx: CanManageMembers, db: DbSession
) -> ApiResponse[InvitationOut]:
    invitation = InvitationService(db).create(ctx, data)
    return ApiResponse(data=invitation, message=_sent_message(invitation))


@router.post(
    "/current/invitations/{invitation_id}/resend", response_model=ApiResponse[InvitationOut]
)
def resend_invitation(
    invitation_id: uuid.UUID, ctx: CanManageMembers, db: DbSession
) -> ApiResponse[InvitationOut]:
    invitation = InvitationService(db).resend(ctx, invitation_id)
    return ApiResponse(data=invitation, message=_sent_message(invitation))


@router.delete("/current/invitations/{invitation_id}", response_model=ApiResponse[None])
def revoke_invitation(
    invitation_id: uuid.UUID, ctx: CanManageMembers, db: DbSession
) -> ApiResponse[None]:
    InvitationService(db).revoke(ctx, invitation_id)
    return ApiResponse(data=None, message="Invitation cancelled. The link no longer works.")


def _sent_message(invitation: InvitationOut) -> str:
    if invitation.email_status == "SENT":
        return f"Invitation sent to {invitation.email}."
    return (
        f"Invitation saved, but we couldn't email {invitation.email} just now. We'll keep "
        "trying automatically for the next hour."
    )
