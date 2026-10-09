"""expenses and expense categories (+ default categories for existing businesses)

Revision ID: 0006
Revises: 0005
Create Date: 2026-10-08 18:15:59.097755+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0006'
down_revision: str | Sequence[str] | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('expense_categories',
    sa.Column('name', sa.String(length=60), nullable=False),
    sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('organization_id', sa.Uuid(), nullable=False),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_expense_categories_organization_id_organizations'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_expense_categories'))
    )
    op.create_index('uq_expense_categories_org_name_active', 'expense_categories', ['organization_id', sa.literal_column('lower(name)')], unique=True, postgresql_where=sa.text('archived_at IS NULL'))
    op.create_table('expenses',
    sa.Column('expense_date', sa.Date(), nullable=False),
    sa.Column('category_id', sa.Uuid(), nullable=False),
    sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('gst_amount', sa.Numeric(precision=12, scale=2), nullable=False),
    sa.Column('payee', sa.String(length=120), nullable=True),
    sa.Column('payment_method', sa.Enum('CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER', name='paymentmethod', native_enum=False, length=16), nullable=False),
    sa.Column('reference', sa.String(length=100), nullable=True),
    sa.Column('notes', sa.String(length=500), nullable=True),
    sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_by_id', sa.Uuid(), nullable=True),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('organization_id', sa.Uuid(), nullable=False),
    sa.ForeignKeyConstraint(['category_id'], ['expense_categories.id'], name=op.f('fk_expenses_category_id_expense_categories'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_expenses_created_by_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_expenses_organization_id_organizations'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_expenses'))
    )
    op.create_index('ix_expenses_org_category_date', 'expenses', ['organization_id', 'category_id', 'expense_date'], unique=False)
    op.create_index('ix_expenses_org_date', 'expenses', ['organization_id', 'expense_date'], unique=False)

    # Data: give every existing business the default categories (new businesses get them on
    # creation, see app.services.expense_service.seed_default_categories). Keep in sync with
    # app.models.expense.DEFAULT_EXPENSE_CATEGORIES.
    op.execute(
        """
        INSERT INTO expense_categories (id, organization_id, name, created_at, updated_at)
        SELECT gen_random_uuid(), o.id, c.name, now(), now()
        FROM organizations o
        CROSS JOIN (VALUES
            ('Rent'), ('Salaries & wages'), ('Electricity & utilities'), ('Purchases / stock'),
            ('Transport & fuel'), ('Phone & internet'), ('Repairs & maintenance'), ('Marketing'),
            ('Office supplies'), ('Taxes & fees'), ('Other')
        ) AS c(name)
        """
    )


def downgrade() -> None:
    op.drop_index('ix_expenses_org_date', table_name='expenses')
    op.drop_index('ix_expenses_org_category_date', table_name='expenses')
    op.drop_table('expenses')
    op.drop_index('uq_expense_categories_org_name_active', table_name='expense_categories', postgresql_where=sa.text('archived_at IS NULL'))
    op.drop_table('expense_categories')
