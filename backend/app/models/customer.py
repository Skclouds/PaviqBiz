import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class Customer(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    __tablename__ = "customers"

    name: Mapped[str] = mapped_column(String(120))
    # Normalized (see app.utils.phone): +919876543210
    phone: Mapped[str | None] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(254))
    gstin: Mapped[str | None] = mapped_column(String(15))
    address: Mapped[str | None] = mapped_column(String(500))
    city: Mapped[str | None] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(80))
    notes: Mapped[str | None] = mapped_column(Text)
    # Customers are archived, never hard-deleted: sales and payments will reference them.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    # Messaging preferences (Phase 17). WhatsApp business messages need the customer's opt-in,
    # recorded with when, by whom and how; a later opt-out (or "STOP" reply) overrides it.
    whatsapp_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    whatsapp_consent_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    whatsapp_consent_note: Mapped[str | None] = mapped_column(String(200))
    whatsapp_opted_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    email_opted_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def can_whatsapp(self) -> bool:
        return self.whatsapp_consent_at is not None and self.whatsapp_opted_out_at is None

    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None


# Indexes follow the list page's query patterns: newest first, A–Z, phone lookup.
Index("ix_customers_org_created", Customer.organization_id, Customer.created_at)
Index("ix_customers_org_name", Customer.organization_id, func.lower(Customer.name))
Index(
    "uq_customers_org_phone_active",
    Customer.organization_id,
    Customer.phone,
    unique=True,
    postgresql_where=text("phone IS NOT NULL AND archived_at IS NULL"),
)
