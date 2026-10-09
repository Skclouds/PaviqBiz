import uuid
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.permissions import Role
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin
from app.models.user import User


class Organization(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A tenant: one business using PaviqBiz."""

    __tablename__ = "organizations"

    name: Mapped[str] = mapped_column(String(120))
    business_type: Mapped[str | None] = mapped_column(String(60))
    phone: Mapped[str | None] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(254))
    address: Mapped[str | None] = mapped_column(String(500))
    city: Mapped[str | None] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(80))
    gstin: Mapped[str | None] = mapped_column(String(15))

    # Invoice settings (Phase 12). The prefix applies to sales created after it's changed.
    invoice_prefix: Mapped[str] = mapped_column(
        String(8), default="S-", server_default=text("'S-'")
    )
    bank_details: Mapped[str | None] = mapped_column(String(500))  # printed on invoices
    invoice_terms: Mapped[str | None] = mapped_column(Text)  # notes / terms on invoices

    # Set by PaviqLabs staff (Phase 19, e.g. fraud or abuse): nobody can use the business until
    # it's lifted. Data is kept. The reason is shown to the business's members.
    suspended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    suspension_reason: Mapped[str | None] = mapped_column(String(300))


class OrganizationMember(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "organization_members"
    __table_args__ = (UniqueConstraint("organization_id", "user_id"),)

    # No separate index: the (organization_id, user_id) unique constraint already serves it.
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE")
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # Stored as plain VARCHAR so new roles don't need a schema change.
    role: Mapped[Role] = mapped_column(
        Enum(Role, native_enum=False, length=20, create_constraint=False, validate_strings=True)
    )

    user: Mapped[User] = relationship(lazy="joined")
    organization: Mapped[Organization] = relationship(lazy="joined")
