"""user locale

Each person's app language (Phase 18): "en" (default for everyone existing), "hi" or "mr".

Revision ID: 0016
Revises: 0015
Create Date: 2026-10-09 15:36:22.406160+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0016'
down_revision: str | Sequence[str] | None = '0015'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('users', sa.Column('locale', sa.String(length=5), server_default=sa.text("'en'"), nullable=False))


def downgrade() -> None:
    op.drop_column('users', 'locale')
