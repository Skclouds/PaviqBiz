"""Customer messaging (Phase 17): each business's WhatsApp/email settings and the log of every
message sent to its customers, with delivery status."""

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.customer import Customer


class MessageChannel(StrEnum):
    WHATSAPP = "WHATSAPP"
    EMAIL = "EMAIL"


class MessageKind(StrEnum):
    INVOICE = "INVOICE"  # a sale's invoice PDF
    RECEIPT = "RECEIPT"  # a payment receipt PDF
    STATEMENT = "STATEMENT"  # statement of account PDF for a period
    REMINDER = "REMINDER"  # payment reminder for what's owed


class MessageStatus(StrEnum):
    QUEUED = "QUEUED"  # waiting for the worker (or retrying after a temporary failure)
    SENT = "SENT"  # accepted by WhatsApp / the email server
    DELIVERED = "DELIVERED"  # WhatsApp: reached the phone
    READ = "READ"  # WhatsApp: opened (only if the customer allows read receipts)
    FAILED = "FAILED"  # refused, undeliverable, or gave up after retries


# Order for status updates that can arrive out of order (a "delivered" after a "read").
STATUS_RANK = {
    MessageStatus.QUEUED: 0,
    MessageStatus.SENT: 1,
    MessageStatus.DELIVERED: 2,
    MessageStatus.READ: 3,
}


class MessagingSettings(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """One row per business. Secrets are stored encrypted (app.core.secrets) and never sent back
    to the browser."""

    __tablename__ = "messaging_settings"
    __table_args__ = (
        Index("uq_messaging_settings_org", "organization_id", unique=True),
        Index("uq_messaging_settings_webhook_key", "webhook_key", unique=True),
    )

    # WhatsApp Cloud API (Meta). The business uses its own WhatsApp Business number.
    whatsapp_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    phone_number_id: Mapped[str | None] = mapped_column(String(32))
    waba_id: Mapped[str | None] = mapped_column(String(32))
    display_phone_number: Mapped[str | None] = mapped_column(String(32))
    verified_name: Mapped[str | None] = mapped_column(String(120))
    access_token_enc: Mapped[str | None] = mapped_column(Text)
    app_secret_enc: Mapped[str | None] = mapped_column(Text)
    # Meta calls /api/v1/webhooks/whatsapp/<webhook_key> with delivery updates; verify_token is
    # what Meta echoes when the webhook is first set up.
    webhook_key: Mapped[str] = mapped_column(String(64))
    verify_token: Mapped[str] = mapped_column(String(64))
    last_webhook_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    connection_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Approved template name per message kind, and their language code (e.g. "en", "en_US").
    templates: Mapped[dict[str, str]] = mapped_column(JSONB, default=dict)
    template_language: Mapped[str] = mapped_column(String(10), default="en")
    # What the business pays Meta per billable message (₹, from Meta's current rate card), for
    # cost estimates; and an optional cap on WhatsApp messages per calendar month.
    cost_per_message: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    monthly_limit: Mapped[int | None] = mapped_column(Integer)
    # Email goes through PaviqBiz's email service, with the business's email as Reply-To.
    email_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )


class CustomerMessage(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """One message to one customer. Sent by the worker (job "message.send"), so a provider
    outage retries instead of failing the request; status follows provider updates."""

    __tablename__ = "customer_messages"
    __table_args__ = (
        Index("ix_customer_messages_org_created", "organization_id", "created_at"),
        Index("ix_customer_messages_org_customer", "organization_id", "customer_id", "created_at"),
        Index("ix_customer_messages_provider_id", "provider_message_id"),
        Index("ix_customer_messages_org_sale", "organization_id", "sale_id"),
    )

    customer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"))
    channel: Mapped[MessageChannel] = mapped_column(
        Enum(MessageChannel, native_enum=False, length=10, create_constraint=False)
    )
    kind: Mapped[MessageKind] = mapped_column(
        Enum(MessageKind, native_enum=False, length=12, create_constraint=False)
    )
    status: Mapped[MessageStatus] = mapped_column(
        Enum(MessageStatus, native_enum=False, length=12, create_constraint=False),
        default=MessageStatus.QUEUED,
    )
    to_address: Mapped[str] = mapped_column(String(254))  # +91… or an email address
    sale_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sales.id", ondelete="SET NULL"))
    payment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("payments.id", ondelete="SET NULL")
    )
    # e.g. {"date_from": "...", "date_to": "..."} for a statement.
    params: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    template_name: Mapped[str | None] = mapped_column(String(80))
    subject: Mapped[str | None] = mapped_column(String(200))
    preview: Mapped[str | None] = mapped_column(Text)  # what the customer reads (for the log)
    provider_message_id: Mapped[str | None] = mapped_column(String(200))
    error_code: Mapped[str | None] = mapped_column(String(40))
    error_message: Mapped[str | None] = mapped_column(String(300))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    # Estimate at send time; `billable` / `pricing_category` come from WhatsApp's status update.
    cost_estimate: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    billable: Mapped[bool | None] = mapped_column(Boolean)
    pricing_category: Mapped[str | None] = mapped_column(String(30))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    failed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    customer: Mapped[Customer] = relationship(lazy="joined")
