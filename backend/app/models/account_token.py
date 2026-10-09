import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.permissions import Role
from app.models.base import UUIDPrimaryKeyMixin, utc_now
from app.models.organization import Organization
from app.models.user import User


class TokenPurpose(StrEnum):
    VERIFY_EMAIL = "VERIFY_EMAIL"
    RESET_PASSWORD = "RESET_PASSWORD"  # noqa: S105 (a purpose, not a password)
    INVITATION = "INVITATION"


class AccountToken(UUIDPrimaryKeyMixin, Base):
    """A single-use, expiring link sent by email (confirm email, reset password, invitation).

    Only the SHA-256 of the random token is stored; the token itself exists only in the email.
    A token is usable while used_at and revoked_at are empty and expires_at is in the future.
    """

    __tablename__ = "account_tokens"
    __table_args__ = (
        Index("ix_account_tokens_user_purpose", "user_id", "purpose"),
        Index(
            "ix_account_tokens_open_invitations",
            "organization_id",
            "email",
            postgresql_where=text(
                "purpose = 'INVITATION' AND used_at IS NULL AND revoked_at IS NULL"
            ),
        ),
        Index("ix_account_tokens_expires_at", "expires_at"),
    )

    purpose: Mapped[TokenPurpose] = mapped_column(
        Enum(TokenPurpose, native_enum=False, length=20, create_constraint=False)
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    email: Mapped[str] = mapped_column(String(254))  # lower-cased; where the link was sent
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # Invitations only: which business, as which role, invited by whom.
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    role: Mapped[Role | None] = mapped_column(
        Enum(Role, native_enum=False, length=20, create_constraint=False)
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Delivery of the most recent email for this token ("SENT" / "FAILED"), and how often sent.
    last_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_email_status: Mapped[str | None] = mapped_column(String(10))
    send_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))

    organization: Mapped[Organization | None] = relationship(lazy="joined")
    created_by: Mapped[User | None] = relationship(foreign_keys=[created_by_id], lazy="joined")

    def is_open(self, now: datetime) -> bool:
        return self.used_at is None and self.revoked_at is None and self.expires_at > now
