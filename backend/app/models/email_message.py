import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import UUIDPrimaryKeyMixin, utc_now


class EmailStatus(StrEnum):
    SENT = "SENT"  # accepted by the email provider (not proof it reached the inbox)
    FAILED = "FAILED"  # the provider refused it or couldn't be reached


class EmailMessage(UUIDPrimaryKeyMixin, Base):
    """Delivery log for every transactional email. The body is never stored: it can contain a
    single-use link, which must exist only in the recipient's inbox."""

    __tablename__ = "email_messages"
    __table_args__ = (
        Index("ix_email_messages_to_created", "to_email", "created_at"),
        Index("ix_email_messages_org_created", "organization_id", "created_at"),
        Index("ix_email_messages_created", "created_at"),
    )

    to_email: Mapped[str] = mapped_column(String(254))
    template: Mapped[str] = mapped_column(String(40))  # e.g. "verify_email", "invitation"
    subject: Mapped[str] = mapped_column(String(200))
    status: Mapped[EmailStatus] = mapped_column(
        Enum(EmailStatus, native_enum=False, length=10, create_constraint=False)
    )
    attempts: Mapped[int] = mapped_column(Integer, default=1)
    error: Mapped[str | None] = mapped_column(String(300))  # short, no secrets
    provider_message_id: Mapped[str | None] = mapped_column(String(200))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
