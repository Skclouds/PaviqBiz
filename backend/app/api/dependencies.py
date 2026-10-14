"""Shared FastAPI dependencies, including authentication and tenant authorization.

Every protected route depends on one of:
- CurrentAuth:    authenticated user + live session (no business required, e.g. onboarding)
- CurrentTenant:  authenticated user who is a verified member of their active business
- require_permission(Permission.X): CurrentTenant whose role grants X

The active organization comes from the server-side session, never from the request, and
membership + role are re-read from the database on every request.

The access token comes from the `pb_access` cookie (web) or an `Authorization: Bearer` header
(Android app, Phase M1). Both are the same short-lived JWT tied to the same server-side session,
so revocation, tenancy and permissions behave identically. A bearer header can't be attached by
a browser on its own, so it adds no CSRF exposure.
"""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.cookies import ACCESS_COOKIE
from app.billing.entitlements import require_feature
from app.billing.plans import Feature
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AuthenticationError, NotFoundError, PermissionDeniedError
from app.core.permissions import Permission
from app.core.platform import PlatformPermission
from app.core.security import decode_access_token
from app.models.auth_session import AuthSession
from app.models.platform import PlatformAdmin
from app.repositories.organization_repository import MembershipRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.user_repository import UserRepository
from app.services.context import AuthContext, ClientInfo, PlatformContext, TenantContext

DbSession = Annotated[Session, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


def get_client_info(request: Request) -> ClientInfo:
    return ClientInfo(
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )


Client = Annotated[ClientInfo, Depends(get_client_info)]


def access_token_from(request: Request) -> str | None:
    """The bearer header when one is sent (the app), otherwise the web cookie."""
    header = request.headers.get("authorization")
    if header:
        scheme, _, value = header.partition(" ")
        return value.strip() or None if scheme.lower() == "bearer" else None
    return request.cookies.get(ACCESS_COOKIE)


def get_auth_context(request: Request, db: DbSession, client: Client) -> AuthContext:
    token = access_token_from(request)
    claims = decode_access_token(token) if token else None
    if claims is None:
        raise AuthenticationError()

    session = SessionRepository(db).get(claims.session_id)
    if (
        session is None
        or session.user_id != claims.user_id
        or session.revoked_at is not None
        or session.expires_at <= datetime.now(UTC)
    ):
        raise AuthenticationError()

    user = UserRepository(db).get(claims.user_id)
    if user is None or not user.is_active:
        raise AuthenticationError()

    # Picked up by the access log (ids only; never names, emails or tokens).
    request.state.user_id = str(user.id)
    request.state.organization_id = str(session.organization_id or "") or None

    return AuthContext(user=user, session=session, client=client)


CurrentAuth = Annotated[AuthContext, Depends(get_auth_context)]


def get_optional_auth(request: Request, db: DbSession, client: Client) -> AuthContext | None:
    """The signed-in user if there is one, else None (for pages anyone can open)."""
    try:
        return get_auth_context(request, db, client)
    except AuthenticationError:
        return None


OptionalAuth = Annotated[AuthContext | None, Depends(get_optional_auth)]


def get_tenant_context(auth: CurrentAuth, db: DbSession) -> TenantContext:
    organization_id = auth.session.organization_id
    if organization_id is None:
        raise PermissionDeniedError(
            "Create or select a business to continue.", code="ORGANIZATION_REQUIRED"
        )
    membership = MembershipRepository(db).get_membership(
        organization_id=organization_id, user_id=auth.user.id
    )
    if membership is None:
        raise PermissionDeniedError(
            "You no longer have access to this business.", code="ORGANIZATION_ACCESS_DENIED"
        )
    organization = membership.organization
    if organization.suspended_at is not None:
        reason = (
            f" Reason: {organization.suspension_reason}." if organization.suspension_reason else ""
        )
        raise PermissionDeniedError(
            f"{organization.name} has been suspended by PaviqBiz.{reason} Contact PaviqBiz "
            "support to resolve this. Your data is safe.",
            code="ORGANIZATION_SUSPENDED",
        )
    return TenantContext(
        user=auth.user,
        session=auth.session,
        organization=membership.organization,
        role=membership.role,
        client=auth.client,
    )


CurrentTenant = Annotated[TenantContext, Depends(get_tenant_context)]


def require_permission(
    permission: Permission, *, feature: Feature | None = None
) -> Callable[..., TenantContext]:
    """The role must grant `permission`; with `feature`, the business's plan must include it
    too (Phase 19). Plan checks come second so a staff member sees "no permission", not an
    upgrade prompt they can't act on."""

    def dependency(ctx: CurrentTenant, db: DbSession) -> TenantContext:
        if not ctx.can(permission):
            raise PermissionDeniedError()
        if feature is not None:
            require_feature(db, ctx.organization.id, feature)
        return ctx

    return dependency


# ---- platform admin console (Phase 19) ------------------------------------------------------


def get_platform_context(
    auth: CurrentAuth, db: DbSession, settings: AppSettings
) -> PlatformContext:
    """PaviqLabs staff only. Anyone else gets a plain 404 (the console's existence isn't
    advertised). Staff need a confirmed email and a sign-in from the last
    PLATFORM_ADMIN_SESSION_HOURS (refreshing the session doesn't extend that)."""
    admin = db.scalar(select(PlatformAdmin).where(PlatformAdmin.user_id == auth.user.id))
    if admin is None:
        raise NotFoundError("Not found")
    if not auth.user.email_verified:
        raise PermissionDeniedError(
            "Confirm your email address to use the admin console.", code="EMAIL_NOT_VERIFIED"
        )
    signed_in_at = db.scalar(
        select(func.min(AuthSession.created_at)).where(
            AuthSession.family_id == auth.session.family_id
        )
    )
    max_age = timedelta(hours=settings.PLATFORM_ADMIN_SESSION_HOURS)
    if signed_in_at is None or datetime.now(UTC) - signed_in_at > max_age:
        raise PermissionDeniedError(
            "For security, sign in again to use the admin console.", code="REAUTH_REQUIRED"
        )
    return PlatformContext(
        user=auth.user, session=auth.session, role=admin.role, client=auth.client
    )


CurrentPlatformAdmin = Annotated[PlatformContext, Depends(get_platform_context)]


def require_platform(permission: PlatformPermission) -> Callable[..., PlatformContext]:
    def dependency(ctx: CurrentPlatformAdmin) -> PlatformContext:
        if not ctx.can(permission):
            raise PermissionDeniedError(
                "Your admin role can't do this. Ask a PaviqBiz administrator."
            )
        return ctx

    return dependency
