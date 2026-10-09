import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, Enum, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, UUIDPrimaryKeyMixin, utc_now


class NotificationKind(StrEnum):
    TASK_ASSIGNED = "TASK_ASSIGNED"
    TASK_REMINDER = "TASK_REMINDER"
    LOW_STOCK = "LOW_STOCK"
    PROMISE_DUE = "PROMISE_DUE"  # a customer's promise to pay falls due today
    PROMISE_BROKEN = "PROMISE_BROKEN"  # ... and the date passed without the money


class Notification(UUIDPrimaryKeyMixin, OrganizationScopedMixin, Base):
    """A message for one user. In-app today; a future worker can also deliver these rows over
    WhatsApp / email / push without changing the code that creates them."""

    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_user_org_created", "user_id", "organization_id", "created_at"),
        Index(
            "ix_notifications_unread",
            "user_id",
            "organization_id",
            postgresql_where=text("read_at IS NULL"),
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[NotificationKind] = mapped_column(
        Enum(NotificationKind, native_enum=False, length=24, create_constraint=False)
    )
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str | None] = mapped_column(String(500))
    # App-relative link, e.g. "/tasks?open=<id>".
    link: Mapped[str | None] = mapped_column(String(300))
    entity_type: Mapped[str | None] = mapped_column(String(40))
    entity_id: Mapped[uuid.UUID | None]
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
