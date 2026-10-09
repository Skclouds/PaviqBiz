from datetime import datetime

from sqlalchemy import Boolean, DateTime, String, text, true
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "users"

    # Always stored lower-cased (see UserRepository) so uniqueness is case-insensitive.
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=true(), default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set when the person proves they own the email (confirmation link, password reset link,
    # or accepting an emailed invitation). Phase 13.
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Language of the app for this person (Phase 18): "en", "hi" (Hindi) or "mr" (Marathi).
    locale: Mapped[str] = mapped_column(String(5), default="en", server_default=text("'en'"))

    @property
    def email_verified(self) -> bool:
        return self.email_verified_at is not None
