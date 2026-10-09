import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.platform import PlatformRole
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin, utc_now
from app.models.user import User


class PlatformAdmin(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A PaviqLabs staff account allowed into the admin console (Phase 19). Granted and revoked
    only from the command line; deleting the row removes access at the next request."""

    __tablename__ = "platform_admins"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True
    )
    role: Mapped[PlatformRole] = mapped_column(
        Enum(
            PlatformRole, native_enum=False, length=20, create_constraint=False,
            validate_strings=True,
        )
    )  # fmt: skip

    user: Mapped[User] = relationship(lazy="joined")


class PlatformAuditLog(UUIDPrimaryKeyMixin, Base):
    """Append-only record of what platform staff did (and to which business). Never secrets."""

    __tablename__ = "platform_audit_logs"
    __table_args__ = (Index("ix_platform_audit_logs_created", "created_at"),)

    admin_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="SET NULL"), index=True
    )
    action: Mapped[str] = mapped_column(String(60))
    details: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    ip_address: Mapped[str | None] = mapped_column(String(45))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, server_default=func.now(), nullable=False
    )
