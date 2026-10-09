"""production indexes

Revision ID: 0009
Revises: 0008
Create Date: 2026-10-09 02:44:59.025837+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        op.f("ix_auth_sessions_expires_at"), "auth_sessions", ["expires_at"], unique=False
    )
    op.create_index(
        "ix_sales_org_open_dues",
        "sales",
        ["organization_id", "due_date"],
        unique=False,
        postgresql_where=sa.text("status = 'COMPLETED' AND amount_paid < total"),
    )


def downgrade() -> None:
    op.drop_index(
        "ix_sales_org_open_dues",
        table_name="sales",
        postgresql_where=sa.text("status = 'COMPLETED' AND amount_paid < total"),
    )
    op.drop_index(op.f("ix_auth_sessions_expires_at"), table_name="auth_sessions")
