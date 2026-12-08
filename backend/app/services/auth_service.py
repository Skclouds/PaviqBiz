"""Signup, login, token refresh/rotation, logout and organization switching."""

import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import (
    AuthenticationError,
    ConflictError,
    NotFoundError,
    TooManyRequestsError,
)
from app.core.permissions import permissions_for
from app.core.platform import platform_permissions_for
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    password_needs_rehash,
    verify_password,
)
from app.models.auth_session import AuthSession
from app.models.platform import PlatformAdmin
from app.models.user import User
from app.repositories.organization_repository import MembershipRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    ActiveOrganizationOut,
    LoginRequest,
    MembershipOut,
    SessionOut,
    SignupRequest,
    UserOut,
)
from app.services.activity_service import record_activity
from app.services.billing_service import session_subscription
from app.services.context import AuthContext, ClientInfo

logger = logging.getLogger("app.auth")

_settings = get_settings()
login_limiter = SlidingWindowLimiter(_settings.LOGIN_MAX_ATTEMPTS, _settings.LOGIN_WINDOW_SECONDS)
# Backstop per account, whatever the IP: stops slow brute force spread over many addresses.
account_limiter = SlidingWindowLimiter(
    _settings.LOGIN_MAX_ATTEMPTS * 4, _settings.LOGIN_WINDOW_SECONDS
)

# Account creation per IP: stops scripted mass signups (each one also sends an email).
signup_limiter = SlidingWindowLimiter(10, 60 * 60)

INVALID_CREDENTIALS = "Incorrect email or password"
SESSION_EXPIRED = "Your session has expired. Please log in again."


@dataclass(frozen=True)
class IssuedTokens:
    access_token: str
    access_expires_at: datetime
    refresh_token: str
    refresh_expires_at: datetime


@dataclass(frozen=True)
class AuthResult:
    session: SessionOut
    tokens: IssuedTokens


class AuthService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.users = UserRepository(db)
        self.sessions = SessionRepository(db)
        self.memberships = MembershipRepository(db)

    # ---- public operations -------------------------------------------------------------

    def signup(self, data: SignupRequest, client: ClientInfo) -> AuthResult:
        signup_key = client.ip_address or "unknown"
        if signup_limiter.is_blocked(signup_key):
            logger.warning("auth.signup_rate_limited", extra={"ip": client.ip_address})
            raise TooManyRequestsError(
                "Too many accounts were created from your network. Please try again later."
            )
        # Every attempt counts (including "email already registered"): also slows down using
        # signup to find out which emails have accounts.
        signup_limiter.record_failure(signup_key)
        if self.users.get_by_email(data.email) is not None:
            raise ConflictError(
                "An account with this email already exists. Try logging in.",
                code="EMAIL_ALREADY_REGISTERED",
            )
        try:
            user = self.users.add(
                email=data.email,
                full_name=data.full_name,
                password_hash=hash_password(data.password),
                locale=data.locale,
            )
        except IntegrityError:
            # Lost a race with a simultaneous signup for the same email.
            self.db.rollback()
            raise ConflictError(
                "An account with this email already exists. Try logging in.",
                code="EMAIL_ALREADY_REGISTERED",
            ) from None
        session, tokens = self._start_session(user, organization_id=None, client=client)
        record_activity(
            self.db,
            "user.signed_up",
            user_id=user.id,
            entity_type="user",
            entity_id=user.id,
            ip_address=client.ip_address,
        )
        self.db.commit()
        return AuthResult(self.session_view(user, session), tokens)

    def login(self, data: LoginRequest, client: ClientInfo) -> AuthResult:
        limiter_key = f"{client.ip_address}|{data.email}"
        if login_limiter.is_blocked(limiter_key) or account_limiter.is_blocked(data.email):
            logger.warning("auth.login_rate_limited", extra={"ip": client.ip_address})
            raise TooManyRequestsError()

        user = self.users.get_by_email(data.email)
        password_ok = verify_password(data.password, user.password_hash if user else None)
        if user is None or not password_ok or not user.is_active:
            login_limiter.record_failure(limiter_key)
            account_limiter.record_failure(data.email)
            if user is not None:
                record_activity(
                    self.db,
                    "user.login_failed",
                    user_id=user.id,
                    entity_type="user",
                    entity_id=user.id,
                    ip_address=client.ip_address,
                )
                self.db.commit()
            else:
                logger.info("auth.login_failed_unknown_email", extra={"ip": client.ip_address})
            raise AuthenticationError(INVALID_CREDENTIALS, code="INVALID_CREDENTIALS")

        login_limiter.reset(limiter_key)
        account_limiter.reset(data.email)
        if password_needs_rehash(user.password_hash):
            user.password_hash = hash_password(data.password)
        user.last_login_at = datetime.now(UTC)

        # Resume in the first business the user belongs to (if any).
        memberships = self.memberships.list_for_user(user.id)
        organization_id = memberships[0].organization_id if memberships else None
        session, tokens = self._start_session(user, organization_id=organization_id, client=client)
        record_activity(
            self.db,
            "user.logged_in",
            organization_id=organization_id,
            user_id=user.id,
            entity_type="user",
            entity_id=user.id,
            ip_address=client.ip_address,
        )
        self.db.commit()
        return AuthResult(self.session_view(user, session), tokens)

    def refresh(self, refresh_token: str | None, client: ClientInfo) -> AuthResult:
        if not refresh_token:
            raise AuthenticationError(SESSION_EXPIRED, code="SESSION_EXPIRED")

        current = self.sessions.get_by_token_hash(hash_token(refresh_token))
        if current is None:
            raise AuthenticationError(SESSION_EXPIRED, code="SESSION_EXPIRED")

        if current.revoked_at is not None:
            # A rotated-out token was presented again: assume theft and end the whole family.
            self.sessions.revoke_family(current.family_id)
            record_activity(
                self.db,
                "auth.refresh_token_reused",
                user_id=current.user_id,
                entity_type="auth_session",
                entity_id=current.family_id,
                ip_address=client.ip_address,
            )
            self.db.commit()
            logger.warning("auth.refresh_token_reused", extra={"user_id": str(current.user_id)})
            raise AuthenticationError(SESSION_EXPIRED, code="SESSION_EXPIRED")

        user = self.users.get(current.user_id)
        if current.expires_at <= datetime.now(UTC) or user is None or not user.is_active:
            self.sessions.revoke(current)
            self.db.commit()
            raise AuthenticationError(SESSION_EXPIRED, code="SESSION_EXPIRED")

        organization_id = current.organization_id
        if organization_id and not self.memberships.get_membership(
            organization_id=organization_id, user_id=user.id
        ):
            organization_id = None

        self.sessions.revoke(current)
        session, tokens = self._start_session(
            user, organization_id=organization_id, client=client, family_id=current.family_id
        )
        self.db.commit()
        return AuthResult(self.session_view(user, session), tokens)

    def logout(self, refresh_token: str | None, session_id: uuid.UUID | None) -> None:
        session = None
        if refresh_token:
            session = self.sessions.get_by_token_hash(hash_token(refresh_token))
        if session is None and session_id is not None:
            session = self.sessions.get(session_id)
        if session is None:
            return
        self.sessions.revoke_family(session.family_id)
        record_activity(
            self.db,
            "user.logged_out",
            organization_id=session.organization_id,
            user_id=session.user_id,
            entity_type="user",
            entity_id=session.user_id,
        )
        self.db.commit()

    def switch_organization(self, ctx: AuthContext, organization_id: uuid.UUID) -> SessionOut:
        membership = self.memberships.get_membership(
            organization_id=organization_id, user_id=ctx.user.id
        )
        if membership is None:
            # 404, not 403: don't reveal whether another business exists.
            raise NotFoundError("Business not found", code="ORGANIZATION_NOT_FOUND")
        ctx.session.organization_id = organization_id
        record_activity(
            self.db,
            "user.switched_organization",
            organization_id=organization_id,
            user_id=ctx.user.id,
            ip_address=ctx.client.ip_address,
        )
        self.db.commit()
        return self.session_view(ctx.user, ctx.session)

    def start_session(
        self, user: User, *, organization_id: uuid.UUID | None, client: ClientInfo
    ) -> AuthResult:
        """Signs a user in (e.g. right after accepting an invitation). Caller commits."""
        session, tokens = self._start_session(user, organization_id=organization_id, client=client)
        user.last_login_at = datetime.now(UTC)
        return AuthResult(self.session_view(user, session), tokens)

    # ---- helpers -----------------------------------------------------------------------

    def session_view(self, user: User, session: AuthSession) -> SessionOut:
        memberships = self.memberships.list_for_user(user.id)
        active = next(
            (m for m in memberships if m.organization_id == session.organization_id), None
        )
        platform_role = self.db.scalar(
            select(PlatformAdmin.role).where(PlatformAdmin.user_id == user.id)
        )
        return SessionOut(
            user=UserOut.model_validate(user),
            organization=(
                ActiveOrganizationOut(
                    id=active.organization_id,
                    name=active.organization.name,
                    role=active.role,
                    permissions=permissions_for(active.role),
                    subscription=session_subscription(self.db, active.organization_id),
                    suspended=active.organization.suspended_at is not None,
                    suspension_reason=active.organization.suspension_reason,
                )
                if active
                else None
            ),
            memberships=[
                MembershipOut(
                    organization_id=m.organization_id,
                    organization_name=m.organization.name,
                    role=m.role,
                )
                for m in memberships
            ],
            platform_role=platform_role,
            platform_permissions=platform_permissions_for(platform_role),
        )

    def _start_session(
        self,
        user: User,
        *,
        organization_id: uuid.UUID | None,
        client: ClientInfo,
        family_id: uuid.UUID | None = None,
    ) -> tuple[AuthSession, IssuedTokens]:
        refresh_token = generate_refresh_token()
        refresh_expires_at = datetime.now(UTC) + timedelta(days=_settings.REFRESH_TOKEN_EXPIRE_DAYS)
        session = self.sessions.add(
            AuthSession(
                user_id=user.id,
                family_id=family_id or uuid.uuid4(),
                token_hash=hash_token(refresh_token),
                organization_id=organization_id,
                expires_at=refresh_expires_at,
                user_agent=(client.user_agent or "")[:255] or None,
                ip_address=client.ip_address,
            )
        )
        access_token, access_expires_at = create_access_token(
            user_id=user.id, session_id=session.id
        )
        return session, IssuedTokens(
            access_token=access_token,
            access_expires_at=access_expires_at,
            refresh_token=refresh_token,
            refresh_expires_at=refresh_expires_at,
        )
