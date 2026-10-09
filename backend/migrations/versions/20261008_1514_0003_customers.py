"""customers: business-owned customer records (archived, never hard-deleted)

Revision ID: 0003
Revises: 0002
Create Date: 2026-10-08 15:14:18.523168+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0003'
down_revision: str | Sequence[str] | None = '0002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('customers',
    sa.Column('name', sa.String(length=120), nullable=False),
    sa.Column('phone', sa.String(length=20), nullable=True),
    sa.Column('email', sa.String(length=254), nullable=True),
    sa.Column('gstin', sa.String(length=15), nullable=True),
    sa.Column('address', sa.String(length=500), nullable=True),
    sa.Column('city', sa.String(length=80), nullable=True),
    sa.Column('state', sa.String(length=80), nullable=True),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_by_id', sa.Uuid(), nullable=True),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('organization_id', sa.Uuid(), nullable=False),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_customers_created_by_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_customers_organization_id_organizations'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_customers'))
    )
    op.create_index('ix_customers_org_created', 'customers', ['organization_id', 'created_at'], unique=False)
    op.create_index('ix_customers_org_name', 'customers', ['organization_id', sa.literal_column('lower(name)')], unique=False)
    op.create_index('ix_activity_logs_entity', 'activity_logs', ['organization_id', 'entity_type', 'entity_id', 'created_at'], unique=False)
    op.create_index('uq_customers_org_phone_active', 'customers', ['organization_id', 'phone'], unique=True, postgresql_where=sa.text('phone IS NOT NULL AND archived_at IS NULL'))


def downgrade() -> None:
    op.drop_index('ix_activity_logs_entity', table_name='activity_logs')
    op.drop_index('uq_customers_org_phone_active', table_name='customers', postgresql_where=sa.text('phone IS NOT NULL AND archived_at IS NULL'))
    op.drop_index('ix_customers_org_name', table_name='customers')
    op.drop_index('ix_customers_org_created', table_name='customers')
    op.drop_table('customers')
