import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class Supplier(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """Someone the business buys from (Phase 14)."""

    __tablename__ = "suppliers"

    name: Mapped[str] = mapped_column(String(120))
    # Normalized (see app.utils.phone): +919876543210
    phone: Mapped[str | None] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(254))
    gstin: Mapped[str | None] = mapped_column(String(15))
    address: Mapped[str | None] = mapped_column(String(500))
    city: Mapped[str | None] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(80))
    notes: Mapped[str | None] = mapped_column(Text)
    # Archived, never hard-deleted: purchase bills and payments reference suppliers.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None


Index("ix_suppliers_org_name", Supplier.organization_id, func.lower(Supplier.name))
# One active supplier per GSTIN: a GSTIN identifies one registered business.
Index(
    "uq_suppliers_org_gstin_active",
    Supplier.organization_id,
    Supplier.gstin,
    unique=True,
    postgresql_where=text("gstin IS NOT NULL AND archived_at IS NULL"),
)
