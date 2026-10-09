"""collections promises and followups

Promises to pay (amount, promised date, the day it was made; kept/broken is worked out from
payments, not stored) and an append-only follow-up log per customer. New tables only: nothing
existing changes and there is nothing to backfill.

Revision ID: 0014
Revises: 0013
Create Date: 2026-10-09 13:12:08.023604+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0014'
down_revision: str | Sequence[str] | None = '0013'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('collection_followups',
    sa.Column('customer_id', sa.Uuid(), nullable=False),
    sa.Column('kind', sa.Enum('WHATSAPP', 'CALL', 'SMS', 'EMAIL', 'VISIT', 'NOTE', name='followupkind', native_enum=False, length=12), nullable=False),
    sa.Column('note', sa.String(length=500), nullable=True),
    sa.Column('created_by_id', sa.Uuid(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('organization_id', sa.Uuid(), nullable=False),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_collection_followups_created_by_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['customer_id'], ['customers.id'], name=op.f('fk_collection_followups_customer_id_customers'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_collection_followups_organization_id_organizations'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_collection_followups'))
    )
    op.create_index('ix_collection_followups_org_customer_created', 'collection_followups', ['organization_id', 'customer_id', 'created_at'], unique=False)
    op.create_table('payment_promises',
    sa.Column('customer_id', sa.Uuid(), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('made_on', sa.Date(), nullable=False),
    sa.Column('promised_date', sa.Date(), nullable=False),
    sa.Column('note', sa.String(length=300), nullable=True),
    sa.Column('status', sa.Enum('ACTIVE', 'CANCELLED', name='promisestatus', native_enum=False, length=12), nullable=False),
    sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('cancel_reason', sa.String(length=300), nullable=True),
    sa.Column('due_alerted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('broken_alerted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_by_id', sa.Uuid(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('organization_id', sa.Uuid(), nullable=False),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_payment_promises_created_by_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['customer_id'], ['customers.id'], name=op.f('fk_payment_promises_customer_id_customers'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_payment_promises_organization_id_organizations'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_payment_promises'))
    )
    op.create_index('ix_payment_promises_org_customer_created', 'payment_promises', ['organization_id', 'customer_id', 'created_at'], unique=False)
    op.create_index('ix_payment_promises_org_date_active', 'payment_promises', ['organization_id', 'promised_date'], unique=False, postgresql_where=sa.text("status = 'ACTIVE'"))


def downgrade() -> None:
    op.drop_index('ix_payment_promises_org_date_active', table_name='payment_promises', postgresql_where=sa.text("status = 'ACTIVE'"))
    op.drop_index('ix_payment_promises_org_customer_created', table_name='payment_promises')
    op.drop_table('payment_promises')
    op.drop_index('ix_collection_followups_org_customer_created', table_name='collection_followups')
    op.drop_table('collection_followups')
