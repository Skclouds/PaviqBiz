"""Single-use, expiring account links (confirm email, reset password, invitation)."""

import secrets
import uuid
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.core.permissions import Role
from app.core.security import hash_token
from app.models.account_token import AccountToken, TokenPurpose
from app.models.base import utc_now

LIFETIME = {
    TokenPurpose.VERIFY_EMAIL: timedelta(hours=48),
    TokenPurpose.RESET_PASSWORD: timedelta(hours=1),
    TokenPurpose.INVITATION: timedelta(days=7),
}


class InvalidLinkError(AppError):
    status_code = 400
    code = "LINK_INVALID"
    message = "This link isn't valid. Check you copied the whole link, or ask for a new one."


class ExpiredLinkError(AppError):
    status_code = 400
    code = "LINK_EXPIRED"
    message = "This link has expired. Ask for a new one."


class UsedLinkError(AppError):
    status_code = 400
    code = "LINK_USED"
    message = "This link has already been used. Ask for a new one if you still need it."


def new_raw_token() -> str:
    return secrets.token_urlsafe(32)  # 256 bits


class TokenService:
    def __init__(self, db: Session) -> None:
        self.db = db

    def issue(
        self,
        purpose: TokenPurpose,
        *,
        email: str,
        user_id: uuid.UUID | None = None,
        organization_id: uuid.UUID | None = None,
        role: Role | None = None,
        created_by_id: uuid.UUID | None = None,
    ) -> tuple[AccountToken, str]:
        """Creates a token and returns it with the raw value (to put in the email, nowhere
        else). Earlier open tokens for the same user/purpose stop working: only the newest
        link is valid."""
        now = utc_now()
        if user_id and purpose is not TokenPurpose.INVITATION:
            self.db.execute(
                update(AccountToken)
                .where(
                    AccountToken.user_id == user_id,
                    AccountToken.purpose == purpose,
                    AccountToken.used_at.is_(None),
                    AccountToken.revoked_at.is_(None),
                )
                .values(revoked_at=now)
            )
        raw = new_raw_token()
        token = AccountToken(
            purpose=purpose,
            token_hash=hash_token(raw),
            email=email,
            user_id=user_id,
            organization_id=organization_id,
            role=role,
            created_by_id=created_by_id,
            expires_at=now + LIFETIME[purpose],
        )
        self.db.add(token)
        self.db.flush()
        return token, raw

    def reissue(self, token: AccountToken) -> str:
        """New link for the same token row (invitation resend): the old link stops working."""
        raw = new_raw_token()
        token.token_hash = hash_token(raw)
        token.expires_at = utc_now() + LIFETIME[token.purpose]
        token.revoked_at = None
        return raw

    def peek(self, purpose: TokenPurpose, raw: str) -> AccountToken:
        """The token if it's usable, without using it up (e.g. to show an invitation)."""
        token = self.db.scalar(
            select(AccountToken).where(
                AccountToken.token_hash == hash_token(raw), AccountToken.purpose == purpose
            )
        )
        return self._check(token)

    def consume(self, purpose: TokenPurpose, raw: str) -> AccountToken:
        """Uses the token up. Atomic: of two simultaneous requests with the same link, exactly
        one succeeds."""
        now = utc_now()
        token_id = self.db.scalar(
            update(AccountToken)
            .where(
                AccountToken.token_hash == hash_token(raw),
                AccountToken.purpose == purpose,
                AccountToken.used_at.is_(None),
                AccountToken.revoked_at.is_(None),
                AccountToken.expires_at > now,
            )
            .values(used_at=now)
            .returning(AccountToken.id)
        )
        if token_id is None:
            self.peek(purpose, raw)  # raises the specific reason (invalid / expired / used)
            raise UsedLinkError()  # pragma: no cover (peek always raises here)
        token = self.db.get(AccountToken, token_id)
        if token is None:  # can't happen (we just updated it), but never trust it blindly
            raise InvalidLinkError()
        self.db.refresh(token)
        return token

    @staticmethod
    def _check(token: AccountToken | None) -> AccountToken:
        if token is None or token.revoked_at is not None:
            raise InvalidLinkError()
        if token.used_at is not None:
            raise UsedLinkError()
        if token.expires_at <= utc_now():
            raise ExpiredLinkError()
        return token
