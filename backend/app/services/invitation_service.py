"""Inviting people to a business by email, and accepting invitations (Phase 13)."""

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.billing.entitlements import check_member_limit
from app.core.exceptions import (
    ConflictError,
    NotFoundError,
    PermissionDeniedError,
    TooManyRequestsError,
)
from app.core.permissions import Role
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import hash_password
from app.mail import templates
from app.mail.service import deliver
from app.models.account_token import AccountToken, TokenPurpose
from app.models.base import utc_now
from app.models.email_message import EmailStatus
from app.models.organization import Organization
from app.repositories.organization_repository import MembershipRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import SessionOut
from app.schemas.invitation import (
    InvitationAccept,
    InvitationCreate,
    InvitationOut,
    InvitationPreview,
)
from app.services.account_service import link, retry_email
from app.services.activity_service import record_activity
from app.services.auth_service import AuthResult, AuthService
from app.services.context import AuthContext, ClientInfo, TenantContext
from app.services.token_service import LIFETIME, TokenService

# Invitation emails per business per hour (protects the sending domain's reputation).
invite_limiter = SlidingWindowLimiter(30, 60 * 60)

EMAIL_NOT_VERIFIED = (
    "Confirm your email address before inviting people. Check your inbox for our link, or "
    "resend it from the banner at the top of the page."
)


def invitation_view(token: AccountToken) -> InvitationOut:
    status = "PENDING" if token.expires_at > utc_now() else "EXPIRED"
    return InvitationOut(
        id=token.id,
        email=token.email,
        role=token.role or Role.STAFF,
        status=status,
        invited_by_name=token.created_by.full_name if token.created_by else None,
        created_at=token.created_at,
        expires_at=token.expires_at,
        last_sent_at=token.last_sent_at,
        email_status=token.last_email_status,
    )


class InvitationService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.tokens = TokenService(db)
        self.users = UserRepository(db)
        self.memberships = MembershipRepository(db)

    # ---- owner side ----------------------------------------------------------------------------

    def list_open(self, ctx: TenantContext) -> list[InvitationOut]:
        """Invitations not yet accepted or revoked (expired ones too, so they can be resent)."""
        rows = self.db.scalars(
            select(AccountToken)
            .where(
                AccountToken.organization_id == ctx.organization.id,
                AccountToken.purpose == TokenPurpose.INVITATION,
                AccountToken.used_at.is_(None),
                AccountToken.revoked_at.is_(None),
            )
            .order_by(AccountToken.created_at.desc())
        )
        return [invitation_view(t) for t in rows]

    def create(self, ctx: TenantContext, data: InvitationCreate) -> InvitationOut:
        if not ctx.user.email_verified:
            raise PermissionDeniedError(EMAIL_NOT_VERIFIED, code="EMAIL_NOT_VERIFIED")
        existing_user = self.users.get_by_email(data.email)
        if existing_user and self.memberships.get_membership(
            organization_id=ctx.organization.id, user_id=existing_user.id
        ):
            raise ConflictError("This person is already a member.", code="ALREADY_A_MEMBER")
        check_member_limit(self.db, ctx.organization.id, inviting_email=data.email)
        self._check_rate(ctx)

        # One open invitation per email: inviting again replaces it (new link, new role).
        token = self._open_for_email(ctx.organization.id, data.email)
        if token:
            raw = self.tokens.reissue(token)
            token.role = data.role
            token.created_by_id = ctx.user.id
        else:
            token, raw = self.tokens.issue(
                TokenPurpose.INVITATION,
                email=data.email,
                organization_id=ctx.organization.id,
                role=data.role,
                created_by_id=ctx.user.id,
            )
        self._record(ctx, "invitation.sent", token, {"email": data.email, "role": data.role.value})
        self.db.commit()
        self.send(token, raw, inviter=ctx.user.full_name, organization=ctx.organization)
        return invitation_view(token)

    def resend(self, ctx: TenantContext, invitation_id: uuid.UUID) -> InvitationOut:
        token = self._get_open(ctx, invitation_id)
        self._check_rate(ctx)
        raw = self.tokens.reissue(token)  # the earlier link stops working
        self._record(ctx, "invitation.resent", token, {"email": token.email})
        self.db.commit()
        self.send(token, raw, inviter=ctx.user.full_name, organization=ctx.organization)
        return invitation_view(token)

    def revoke(self, ctx: TenantContext, invitation_id: uuid.UUID) -> None:
        token = self._get_open(ctx, invitation_id)
        token.revoked_at = utc_now()
        self._record(ctx, "invitation.revoked", token, {"email": token.email})
        self.db.commit()

    # ---- invitee side --------------------------------------------------------------------------

    def preview(self, raw: str) -> InvitationPreview:
        token = self.tokens.peek(TokenPurpose.INVITATION, raw)
        organization = self._organization(token)
        return InvitationPreview(
            organization_name=organization.name,
            invited_by_name=token.created_by.full_name if token.created_by else None,
            email=token.email,
            role=token.role or Role.STAFF,
            account_exists=self.users.get_by_email(token.email) is not None,
            expires_at=token.expires_at,
        )

    def accept(
        self, data: InvitationAccept, auth: AuthContext | None, client: ClientInfo
    ) -> tuple[SessionOut, AuthResult | None]:
        """Returns the session to show, plus new sign-in tokens when an account was created."""
        token = self.tokens.peek(TokenPurpose.INVITATION, data.token)
        email = token.email

        if auth is not None:
            if auth.user.email != email:
                raise PermissionDeniedError(
                    f"This invitation was sent to {email}, but you're signed in as "
                    f"{auth.user.email}. Log out and open the link again, or ask the owner to "
                    "invite this email instead.",
                    code="INVITATION_EMAIL_MISMATCH",
                )
            user, result = auth.user, None
        else:
            if self.users.get_by_email(email) is not None:
                raise ConflictError(
                    f"You already have a PaviqBiz account with {email}. Log in to accept the "
                    "invitation.",
                    code="ACCOUNT_EXISTS",
                )
            if not data.full_name or not data.password:
                raise ConflictError(
                    "Enter your name and choose a password to create your account.",
                    code="ACCOUNT_DETAILS_REQUIRED",
                )
            user, result = None, None

        if token.organization_id and not (
            user is not None
            and self.memberships.get_membership(
                organization_id=token.organization_id, user_id=user.id
            )
        ):
            check_member_limit(self.db, token.organization_id, for_invitee=True)
        token = self.tokens.consume(TokenPurpose.INVITATION, data.token)  # one use, atomically
        organization = self._organization(token)
        if user is None:
            try:
                user = self.users.add(
                    email=email,
                    full_name=data.full_name or "",
                    password_hash=hash_password(data.password or ""),
                )
            except IntegrityError:
                self.db.rollback()  # also un-uses the token
                raise ConflictError(
                    f"An account with {email} was just created. Log in to accept the invitation.",
                    code="ACCOUNT_EXISTS",
                ) from None
            record_activity(
                self.db, "user.signed_up", user_id=user.id, entity_type="user", entity_id=user.id,
                ip_address=client.ip_address,
            )  # fmt: skip
        # Opening the emailed link proves they own the address.
        user.email_verified_at = user.email_verified_at or utc_now()

        member = self.memberships.get_membership(organization_id=organization.id, user_id=user.id)
        if member is None:
            member = self.memberships.add(
                organization_id=organization.id,
                user_id=user.id,
                role=token.role or Role.STAFF,
            )
            record_activity(
                self.db,
                "invitation.accepted",
                organization_id=organization.id,
                user_id=user.id,
                entity_type="organization_member",
                entity_id=member.id,
                details={"email": email, "role": member.role.value},
                ip_address=client.ip_address,
            )

        auth_service = AuthService(self.db)
        if auth is not None:
            auth.session.organization_id = organization.id  # open the business they joined
            self.db.commit()
            return auth_service.session_view(user, auth.session), None
        result = auth_service.start_session(user, organization_id=organization.id, client=client)
        self.db.commit()
        return result.session, result

    # ---- helpers -------------------------------------------------------------------------------

    def _check_rate(self, ctx: TenantContext) -> None:
        key = str(ctx.organization.id)
        if invite_limiter.is_blocked(key):
            raise TooManyRequestsError(
                "You've sent a lot of invitations in the last hour. Please try again later."
            )
        invite_limiter.record_failure(key)

    def _open_for_email(self, organization_id: uuid.UUID, email: str) -> AccountToken | None:
        return self.db.scalar(
            select(AccountToken).where(
                AccountToken.organization_id == organization_id,
                AccountToken.purpose == TokenPurpose.INVITATION,
                AccountToken.email == email,
                AccountToken.used_at.is_(None),
                AccountToken.revoked_at.is_(None),
            )
        )

    def _get_open(self, ctx: TenantContext, invitation_id: uuid.UUID) -> AccountToken:
        token = self.db.get(AccountToken, invitation_id)
        if (
            token is None
            or token.organization_id != ctx.organization.id  # other businesses: 404
            or token.purpose != TokenPurpose.INVITATION
            or token.used_at is not None
            or token.revoked_at is not None
        ):
            raise NotFoundError("Invitation not found", code="INVITATION_NOT_FOUND")
        return token

    def _organization(self, token: AccountToken) -> Organization:
        if token.organization is None:
            raise NotFoundError("This business no longer exists.", code="ORGANIZATION_NOT_FOUND")
        return token.organization

    def send(
        self,
        token: AccountToken,
        raw: str,
        *,
        inviter: str,
        organization: Organization,
        retry: bool = True,
    ) -> EmailStatus:
        """Emails the invitation link. If that fails, the worker retries with a new link."""
        days = LIFETIME[TokenPurpose.INVITATION].days
        rendered = templates.invitation(
            inviter=inviter,
            business=organization.name,
            role=(token.role or Role.STAFF),
            link=link("/invite", raw),
            days=days,
            email=token.email,
        )
        status = deliver(self.db, rendered, to=token.email, organization_id=organization.id)
        token.last_sent_at = utc_now()
        token.last_email_status = status.value
        token.send_count += 1
        self.db.commit()
        if status is EmailStatus.FAILED and retry:
            retry_email(
                self.db, "email.invitation", {"invitation_id": str(token.id)}, key=str(token.id)
            )
        return status

    def resend_from_worker(self, invitation_id: uuid.UUID) -> EmailStatus | None:
        """The worker's retry: a new link for a still-open invitation (None = nothing to do)."""
        token = self.db.get(AccountToken, invitation_id)
        if token is None or token.used_at or token.revoked_at or token.organization is None:
            return None
        raw = self.tokens.reissue(token)
        self.db.commit()
        inviter = token.created_by.full_name if token.created_by else "Your team"
        return self.send(token, raw, inviter=inviter, organization=token.organization, retry=False)

    def _record(
        self, ctx: TenantContext, action: str, token: AccountToken, details: dict[str, object]
    ) -> None:
        record_activity(
            self.db,
            action,
            organization_id=ctx.organization.id,
            user_id=ctx.user.id,
            entity_type="invitation",
            entity_id=token.id,
            details=details,
            ip_address=ctx.client.ip_address,
        )
