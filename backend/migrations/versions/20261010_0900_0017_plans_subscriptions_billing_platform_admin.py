"""plans, subscriptions, billing and platform admin

Phase 19: PaviqBiz's own plans and prepaid billing, platform staff accounts and their audit log,
and business suspension. Seeds the three launch plans; every existing business starts a 14-day
trial of Growth (so nobody loses features the day this is deployed).

Revision ID: 0017
Revises: 0016
Create Date: 2026-10-10 09:00:00+00:00
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0017"
down_revision: str | Sequence[str] | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Launch prices (GST included) and limits. PaviqLabs can change them in the admin console.
PLANS = [
    {
        "code": "STARTER",
        "name": "Starter",
        "description": "For getting started: sales, payments, customers and stock.",
        "price_monthly": Decimal("0"),
        "price_yearly": Decimal("0"),
        "max_members": 2,
        "max_sales_per_month": 50,
        "features": [],
        "sort_order": 1,
    },
    {
        "code": "GROWTH",
        "name": "Growth",
        "description": "For a busy shop with a small team.",
        "price_monthly": Decimal("499"),
        "price_yearly": Decimal("4990"),
        "max_members": 5,
        "max_sales_per_month": 1000,
        "features": ["PURCHASES", "MESSAGING"],
        "sort_order": 2,
    },
    {
        "code": "PRO",
        "name": "Pro",
        "description": "For larger teams and high sales volumes.",
        "price_monthly": Decimal("999"),
        "price_yearly": Decimal("9990"),
        "max_members": 20,
        "max_sales_per_month": None,
        "features": ["PURCHASES", "MESSAGING"],
        "sort_order": 3,
    },
]
TRIAL_DAYS = 14


def _ts(name: str, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    op.add_column("organizations", _ts("suspended_at"))
    op.add_column("organizations", sa.Column("suspension_reason", sa.String(300), nullable=True))

    plans = op.create_table(
        "plans",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("description", sa.String(200), nullable=False),
        sa.Column("price_monthly", sa.Numeric(10, 2), nullable=False),
        sa.Column("price_yearly", sa.Numeric(10, 2), nullable=False),
        sa.Column("max_members", sa.Integer(), nullable=True),
        sa.Column("max_sales_per_month", sa.Integer(), nullable=True),
        sa.Column("features", postgresql.JSONB(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_available", sa.Boolean(), server_default=sa.true(), nullable=False),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plans")),
        sa.UniqueConstraint("code", name=op.f("uq_plans_code")),
    )

    op.create_table(
        "subscriptions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("cycle", sa.String(10), nullable=True),
        _ts("trial_ends_at"),
        _ts("current_period_start"),
        _ts("current_period_end"),
        _ts("grace_ends_at"),
        sa.Column("reminders_sent", postgresql.JSONB(), nullable=False),
        *_timestamps(),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], name=op.f("fk_subscriptions_organization_id_organizations"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["plan_id"], ["plans.id"], name=op.f("fk_subscriptions_plan_id_plans"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_subscriptions")),
        sa.UniqueConstraint("organization_id", name=op.f("uq_subscriptions_organization_id")),
    )
    op.create_index("ix_subscriptions_status", "subscriptions", ["status"])

    op.create_table(
        "billing_payments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column("plan_name", sa.String(40), nullable=False),
        sa.Column("cycle", sa.String(10), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("provider", sa.String(20), nullable=False),
        sa.Column("provider_order_id", sa.String(64), nullable=True),
        sa.Column("provider_payment_id", sa.String(64), nullable=True),
        sa.Column("list_price", sa.Numeric(10, 2), nullable=False),
        sa.Column("credit", sa.Numeric(10, 2), nullable=False),
        sa.Column("amount", sa.Numeric(10, 2), nullable=False),
        sa.Column("taxable_value", sa.Numeric(10, 2), nullable=True),
        sa.Column("cgst", sa.Numeric(10, 2), nullable=True),
        sa.Column("sgst", sa.Numeric(10, 2), nullable=True),
        sa.Column("igst", sa.Numeric(10, 2), nullable=True),
        sa.Column("invoice_number", sa.String(30), nullable=True),
        sa.Column("seller_snapshot", postgresql.JSONB(), nullable=True),
        sa.Column("buyer_snapshot", postgresql.JSONB(), nullable=True),
        _ts("period_start"),
        _ts("period_end"),
        sa.Column("starts", sa.String(10), nullable=False),
        _ts("paid_at"),
        _ts("applied_at"),
        sa.Column("failure_reason", sa.String(300), nullable=True),
        sa.Column("reference", sa.String(100), nullable=True),
        sa.Column("note", sa.String(300), nullable=True),
        sa.Column("created_by_id", sa.Uuid(), nullable=True),
        *_timestamps(),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], name=op.f("fk_billing_payments_organization_id_organizations"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["plan_id"], ["plans.id"], name=op.f("fk_billing_payments_plan_id_plans"), ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"], name=op.f("fk_billing_payments_created_by_id_users"), ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_payments")),
        sa.UniqueConstraint("invoice_number", name=op.f("uq_billing_payments_invoice_number")),
        sa.UniqueConstraint("provider", "provider_order_id", name="uq_billing_payments_provider_order"),
        sa.UniqueConstraint("provider", "provider_payment_id", name="uq_billing_payments_provider_payment"),
    )
    op.create_index("ix_billing_payments_org_created", "billing_payments", ["organization_id", "created_at"])
    op.create_index("ix_billing_payments_due", "billing_payments", ["status", "applied_at", "period_start"])

    op.create_table(
        "billing_invoice_counters",
        sa.Column("financial_year", sa.String(7), nullable=False),
        sa.Column("last_number", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("financial_year", name=op.f("pk_billing_invoice_counters")),
    )

    op.create_table(
        "platform_admins",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        *_timestamps(),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_platform_admins_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_platform_admins")),
        sa.UniqueConstraint("user_id", name=op.f("uq_platform_admins_user_id")),
    )

    op.create_table(
        "platform_audit_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("admin_user_id", sa.Uuid(), nullable=True),
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        sa.Column("action", sa.String(60), nullable=False),
        sa.Column("details", postgresql.JSONB(), nullable=True),
        sa.Column("ip_address", sa.String(45), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["admin_user_id"], ["users.id"], name=op.f("fk_platform_audit_logs_admin_user_id_users"), ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], name=op.f("fk_platform_audit_logs_organization_id_organizations"), ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_platform_audit_logs")),
    )
    op.create_index("ix_platform_audit_logs_created", "platform_audit_logs", ["created_at"])
    op.create_index("ix_platform_audit_logs_organization_id", "platform_audit_logs", ["organization_id"])

    # ---- seed plans, and a Growth trial for every existing business ----------------------
    now = datetime.now(UTC)
    ids = {plan["code"]: uuid.uuid4() for plan in PLANS}
    op.bulk_insert(
        plans,
        [
            {**plan, "id": ids[plan["code"]], "is_available": True, "created_at": now, "updated_at": now}
            for plan in PLANS
        ],
    )
    op.get_bind().execute(
        sa.text(
            "INSERT INTO subscriptions (id, organization_id, plan_id, status, trial_ends_at, "
            "reminders_sent, created_at, updated_at) "
            "SELECT gen_random_uuid(), o.id, :plan, 'TRIALING', :ends, '[]'::jsonb, :now, :now "
            "FROM organizations o"
        ),
        {"plan": ids["GROWTH"], "ends": now + timedelta(days=TRIAL_DAYS), "now": now},
    )


def downgrade() -> None:
    op.drop_index("ix_platform_audit_logs_organization_id", table_name="platform_audit_logs")
    op.drop_index("ix_platform_audit_logs_created", table_name="platform_audit_logs")
    op.drop_table("platform_audit_logs")
    op.drop_table("platform_admins")
    op.drop_table("billing_invoice_counters")
    op.drop_index("ix_billing_payments_due", table_name="billing_payments")
    op.drop_index("ix_billing_payments_org_created", table_name="billing_payments")
    op.drop_table("billing_payments")
    op.drop_index("ix_subscriptions_status", table_name="subscriptions")
    op.drop_table("subscriptions")
    op.drop_table("plans")
    op.drop_column("organizations", "suspension_reason")
    op.drop_column("organizations", "suspended_at")
