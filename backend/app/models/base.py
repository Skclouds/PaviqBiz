"""Reusable column mixins for ORM models.

Business-owned tables (customers, sales, ...) use OrganizationScopedMixin so every row carries
its organization_id; see app.repositories.base.TenantRepository for how queries are scoped.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import DateTime, ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column


class UUIDPrimaryKeyMixin:
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)


def utc_now() -> datetime:
    return datetime.now(UTC)


class TimestampMixin:
    # Set by the application at insert/update time. PostgreSQL's now() is the *transaction*
    # start time, so rows written in one transaction would otherwise share a timestamp and
    # "newest first" ordering would be arbitrary. server_default covers raw SQL inserts.
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
        nullable=False,
    )


class OrganizationScopedMixin:
    """For business-owned tables. Not indexed on its own: each table declares composite indexes
    starting with organization_id that match its real queries."""

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
