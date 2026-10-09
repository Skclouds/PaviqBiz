"""customer messaging

Per-business messaging settings (WhatsApp Cloud API connection with encrypted secrets, template
names, cost per message, monthly cap), the customer message log with delivery status, and
WhatsApp consent / opt-out and email opt-out on customers. Existing customers start without
WhatsApp consent: it must be recorded before any WhatsApp message is sent to them.

Revision ID: 0015
Revises: 0014
Create Date: 2026-10-09 14:06:10.148726+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015"
down_revision: str | Sequence[str] | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "messaging_settings",
        sa.Column("whatsapp_enabled", sa.Boolean(), nullable=False),
        sa.Column("phone_number_id", sa.String(length=32), nullable=True),
        sa.Column("waba_id", sa.String(length=32), nullable=True),
        sa.Column("display_phone_number", sa.String(length=32), nullable=True),
        sa.Column("verified_name", sa.String(length=120), nullable=True),
        sa.Column("access_token_enc", sa.Text(), nullable=True),
        sa.Column("app_secret_enc", sa.Text(), nullable=True),
        sa.Column("webhook_key", sa.String(length=64), nullable=False),
        sa.Column("verify_token", sa.String(length=64), nullable=False),
        sa.Column("last_webhook_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("connection_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("templates", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("template_language", sa.String(length=10), nullable=False),
        sa.Column("cost_per_message", sa.Numeric(precision=10, scale=4), nullable=True),
        sa.Column("monthly_limit", sa.Integer(), nullable=True),
        sa.Column("email_enabled", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("updated_by_id", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_messaging_settings_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["updated_by_id"],
            ["users.id"],
            name=op.f("fk_messaging_settings_updated_by_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_messaging_settings")),
    )
    op.create_index(
        "uq_messaging_settings_org", "messaging_settings", ["organization_id"], unique=True
    )
    op.create_index(
        "uq_messaging_settings_webhook_key", "messaging_settings", ["webhook_key"], unique=True
    )
    op.create_table(
        "customer_messages",
        sa.Column("customer_id", sa.Uuid(), nullable=False),
        sa.Column(
            "channel",
            sa.Enum("WHATSAPP", "EMAIL", name="messagechannel", native_enum=False, length=10),
            nullable=False,
        ),
        sa.Column(
            "kind",
            sa.Enum(
                "INVOICE",
                "RECEIPT",
                "STATEMENT",
                "REMINDER",
                name="messagekind",
                native_enum=False,
                length=12,
            ),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.Enum(
                "QUEUED",
                "SENT",
                "DELIVERED",
                "READ",
                "FAILED",
                name="messagestatus",
                native_enum=False,
                length=12,
            ),
            nullable=False,
        ),
        sa.Column("to_address", sa.String(length=254), nullable=False),
        sa.Column("sale_id", sa.Uuid(), nullable=True),
        sa.Column("payment_id", sa.Uuid(), nullable=True),
        sa.Column("params", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("template_name", sa.String(length=80), nullable=True),
        sa.Column("subject", sa.String(length=200), nullable=True),
        sa.Column("preview", sa.Text(), nullable=True),
        sa.Column("provider_message_id", sa.String(length=200), nullable=True),
        sa.Column("error_code", sa.String(length=40), nullable=True),
        sa.Column("error_message", sa.String(length=300), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("cost_estimate", sa.Numeric(precision=10, scale=4), nullable=True),
        sa.Column("billable", sa.Boolean(), nullable=True),
        sa.Column("pricing_category", sa.String(length=30), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("failed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_id", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["created_by_id"],
            ["users.id"],
            name=op.f("fk_customer_messages_created_by_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["customer_id"],
            ["customers.id"],
            name=op.f("fk_customer_messages_customer_id_customers"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_customer_messages_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["payment_id"],
            ["payments.id"],
            name=op.f("fk_customer_messages_payment_id_payments"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["sale_id"],
            ["sales.id"],
            name=op.f("fk_customer_messages_sale_id_sales"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_customer_messages")),
    )
    op.create_index(
        "ix_customer_messages_org_created",
        "customer_messages",
        ["organization_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_customer_messages_org_customer",
        "customer_messages",
        ["organization_id", "customer_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_customer_messages_org_sale",
        "customer_messages",
        ["organization_id", "sale_id"],
        unique=False,
    )
    op.create_index(
        "ix_customer_messages_provider_id",
        "customer_messages",
        ["provider_message_id"],
        unique=False,
    )
    op.add_column(
        "customers", sa.Column("whatsapp_consent_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("customers", sa.Column("whatsapp_consent_by_id", sa.Uuid(), nullable=True))
    op.add_column(
        "customers", sa.Column("whatsapp_consent_note", sa.String(length=200), nullable=True)
    )
    op.add_column(
        "customers", sa.Column("whatsapp_opted_out_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "customers", sa.Column("email_opted_out_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_foreign_key(
        op.f("fk_customers_whatsapp_consent_by_id_users"),
        "customers",
        "users",
        ["whatsapp_consent_by_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("fk_customers_whatsapp_consent_by_id_users"), "customers", type_="foreignkey"
    )
    op.drop_column("customers", "email_opted_out_at")
    op.drop_column("customers", "whatsapp_opted_out_at")
    op.drop_column("customers", "whatsapp_consent_note")
    op.drop_column("customers", "whatsapp_consent_by_id")
    op.drop_column("customers", "whatsapp_consent_at")
    op.drop_index("ix_customer_messages_provider_id", table_name="customer_messages")
    op.drop_index("ix_customer_messages_org_sale", table_name="customer_messages")
    op.drop_index("ix_customer_messages_org_customer", table_name="customer_messages")
    op.drop_index("ix_customer_messages_org_created", table_name="customer_messages")
    op.drop_table("customer_messages")
    op.drop_index("uq_messaging_settings_webhook_key", table_name="messaging_settings")
    op.drop_index("uq_messaging_settings_org", table_name="messaging_settings")
    op.drop_table("messaging_settings")
