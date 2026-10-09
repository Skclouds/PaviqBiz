"""Email confirmation, forgotten / reset passwords and password changes (Phase 13)."""

import logging
from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import FieldValidationError, TooManyRequestsError
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import hash_password, verify_password
from app.jobs.queue import enqueue
from app.mail import templates
from app.mail.service import deliver
from app.models.account_token import TokenPurpose
from app.models.base import utc_now
from app.models.email_message import EmailStatus
from app.models.user import User
from app.repositories.session_repository import SessionRepository
from app.repositories.user_repository import UserRepository
from app.services.activity_service import record_activity
from app.services.context import AuthContext, ClientInfo
from app.services.token_service import LIFETIME, InvalidLinkError, TokenService

logger = logging.getLogger("app.account")

# Email sending is the abuse surface: cap how often anyone can trigger it.
reset_ip_limiter = SlidingWindowLimiter(10, 15 * 60)
reset_email_limiter = SlidingWindowLimiter(3, 60 * 60)
verify_resend_limiter = SlidingWindowLimiter(3, 15 * 60)
# Wrong current passwords on "change password" (someone at an unlocked computer).
change_password_limiter = SlidingWindowLimiter(5, 15 * 60)

# A failed email is retried 1, 2, 4, 8, 16 and 32 minutes later: about an hour in all.
EMAIL_RETRY_DELAY = timedelta(minutes=1)
EMAIL_RETRY_ATTEMPTS = 7

TOO_MANY_EMAILS = "You've asked for several emails in a short time. Please wait a few minutes."


def retry_email(db: Session, kind: str, payload: dict[str, str], *, key: str) -> None:
    """Asks the worker to try a failed email again (with backoff, for about an hour). One
    pending retry per email kind and person."""
    enqueue(
        db,
        kind,
        payload,
        run_at=utc_now() + EMAIL_RETRY_DELAY,
        dedupe_key=f"{kind}:{key}",
        max_attempts=EMAIL_RETRY_ATTEMPTS,
    )
    db.commit()


def link(path: str, raw_token: str) -> str:
    """Tokens go in the URL fragment, which browsers never send to servers or proxies."""
    return f"{get_settings().app_url}{path}#token={raw_token}"


class AccountService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.users = UserRepository(db)
        self.tokens = TokenService(db)

    # ---- email confirmation -----------------------------------------------------------------

    def send_verification(self, user: User, *, retry: bool = True) -> EmailStatus:
        """Issues a fresh confirmation link and emails it (the previous link stops working).
        If sending fails, the worker tries again with a new link (see app.jobs.handlers)."""
        _, raw = self.tokens.issue(TokenPurpose.VERIFY_EMAIL, email=user.email, user_id=user.id)
        self.db.commit()
        hours = int(LIFETIME[TokenPurpose.VERIFY_EMAIL].total_seconds() // 3600)
        rendered = templates.verify_email(
            full_name=user.full_name, link=link("/verify-email", raw), hours=hours
        )
        status = deliver(self.db, rendered, to=user.email, user_id=user.id)
        if status is EmailStatus.FAILED and retry:
            retry_email(self.db, "email.verify", {"user_id": str(user.id)}, key=str(user.id))
        return status

    def resend_verification(self, ctx: AuthContext) -> EmailStatus | None:
        """None = already confirmed (nothing sent)."""
        if ctx.user.email_verified:
            return None
        key = str(ctx.user.id)
        if verify_resend_limiter.is_blocked(key):
            raise TooManyRequestsError(TOO_MANY_EMAILS)
        verify_resend_limiter.record_failure(key)
        return self.send_verification(ctx.user)

    def verify_email(self, raw: str) -> User:
        token = self.tokens.consume(TokenPurpose.VERIFY_EMAIL, raw)
        user = self.users.get(token.user_id) if token.user_id else None
        # The account's email must still be the one the link was sent to.
        if user is None or user.email != token.email:
            self.db.rollback()
            raise InvalidLinkError()
        if user.email_verified_at is None:
            user.email_verified_at = utc_now()
            record_activity(
                self.db,
                "user.email_verified",
                user_id=user.id,
                entity_type="user",
                entity_id=user.id,
            )
        self.db.commit()
        return user

    # ---- forgotten password -----------------------------------------------------------------

    def request_password_reset(self, email: str, client: ClientInfo) -> None:
        """Always looks the same to the caller, whether or not the email has an account."""
        ip_key, email_key = client.ip_address or "unknown", email
        if reset_ip_limiter.is_blocked(ip_key) or reset_email_limiter.is_blocked(email_key):
            raise TooManyRequestsError(TOO_MANY_EMAILS)
        reset_ip_limiter.record_failure(ip_key)
        reset_email_limiter.record_failure(email_key)

        user = self.users.get_by_email(email)
        if user is None or not user.is_active:
            logger.info("password_reset_unknown_email", extra={"ip": client.ip_address})
            return
        _, raw = self.tokens.issue(TokenPurpose.RESET_PASSWORD, email=user.email, user_id=user.id)
        record_activity(
            self.db,
            "user.password_reset_requested",
            user_id=user.id,
            entity_type="user",
            entity_id=user.id,
            ip_address=client.ip_address,
        )
        self.db.commit()
        # The result isn't shown to the caller (it would reveal whether the account exists);
        # failures are retried by the worker and visible in the email log.
        self.send_reset_link(user, raw)

    def send_reset_link(
        self, user: User, raw: str | None = None, *, retry: bool = True
    ) -> EmailStatus:
        """Emails a reset link (a new one if `raw` isn't given, e.g. on a retry)."""
        if raw is None:
            _, raw = self.tokens.issue(
                TokenPurpose.RESET_PASSWORD, email=user.email, user_id=user.id
            )
            self.db.commit()
        minutes = int(LIFETIME[TokenPurpose.RESET_PASSWORD].total_seconds() // 60)
        rendered = templates.reset_password(
            full_name=user.full_name, link=link("/reset-password", raw), minutes=minutes
        )
        status = deliver(self.db, rendered, to=user.email, user_id=user.id)
        if status is EmailStatus.FAILED and retry:
            retry_email(
                self.db, "email.reset_password", {"user_id": str(user.id)}, key=str(user.id)
            )
        return status

    def reset_password(self, raw: str, password: str, client: ClientInfo) -> User:
        token = self.tokens.consume(TokenPurpose.RESET_PASSWORD, raw)
        user = self.users.get(token.user_id) if token.user_id else None
        if user is None or not user.is_active or user.email != token.email:
            self.db.rollback()
            raise InvalidLinkError()
        user.password_hash = hash_password(password)
        # The link proved they can read this inbox.
        user.email_verified_at = user.email_verified_at or utc_now()
        # Whoever had the old password is signed out everywhere.
        SessionRepository(self.db).revoke_all_for_user(user.id)
        record_activity(
            self.db,
            "user.password_reset",
            user_id=user.id,
            entity_type="user",
            entity_id=user.id,
            ip_address=client.ip_address,
        )
        self.db.commit()
        self._notify_password_changed(user)
        return user

    # ---- change password (signed in) ----------------------------------------------------------

    def change_password(self, ctx: AuthContext, current: str, new: str) -> None:
        key = str(ctx.user.id)
        if change_password_limiter.is_blocked(key):
            raise TooManyRequestsError()
        if not verify_password(current, ctx.user.password_hash):
            change_password_limiter.record_failure(key)
            # A field error, not 401: 401 means "session expired" to the app.
            raise FieldValidationError(
                [("current_password", "Your current password isn't correct")]
            )
        change_password_limiter.reset(key)
        ctx.user.password_hash = hash_password(new)
        # Keep this browser signed in; sign out every other device.
        SessionRepository(self.db).revoke_all_for_user(
            ctx.user.id, keep_family=ctx.session.family_id
        )
        record_activity(
            self.db,
            "user.password_changed",
            user_id=ctx.user.id,
            entity_type="user",
            entity_id=ctx.user.id,
            ip_address=ctx.client.ip_address,
        )
        self.db.commit()
        self._notify_password_changed(ctx.user)

    def _notify_password_changed(self, user: User, *, retry: bool = True) -> EmailStatus:
        base = get_settings().app_url
        rendered = templates.password_changed(
            full_name=user.full_name,
            login_link=f"{base}/login",
            reset_link=f"{base}/forgot-password",
        )
        status = deliver(self.db, rendered, to=user.email, user_id=user.id)
        if status is EmailStatus.FAILED and retry:
            retry_email(
                self.db, "email.password_changed", {"user_id": str(user.id)}, key=str(user.id)
            )
        return status

    def notify_password_changed(self, user: User) -> EmailStatus:
        """For the worker's retry: the notice only (no new link)."""
        return self._notify_password_changed(user, retry=False)
