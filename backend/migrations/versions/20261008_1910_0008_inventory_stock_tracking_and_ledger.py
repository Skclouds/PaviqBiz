"""inventory: stock tracking and ledger

Revision ID: 0008
Revises: 0007
Create Date: 2026-10-08 19:10:14.980350+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0008'
down_revision: str | Sequence[str] | None = '0007'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('inventory_transactions',
    sa.Column('product_id', sa.Uuid(), nullable=False),
    sa.Column('movement', sa.Enum('OPENING', 'RECEIVED', 'SALE', 'SALE_REVERSAL', 'ADJUSTMENT', name='stockmovement', native_enum=False, length=16), nullable=False),
    sa.Column('quantity', sa.Numeric(precision=12, scale=3), nullable=False),
    sa.Column('balance_after', sa.Numeric(precision=12, scale=3), nullable=False),
    sa.Column('reason', sa.String(length=200), nullable=True),
    sa.Column('sale_id', sa.Uuid(), nullable=True),
    sa.Column('created_by_id', sa.Uuid(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('organization_id', sa.Uuid(), nullable=False),
    sa.ForeignKeyConstraint(['created_by_id'], ['users.id'], name=op.f('fk_inventory_transactions_created_by_id_users'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_inventory_transactions_organization_id_organizations'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], name=op.f('fk_inventory_transactions_product_id_products'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['sale_id'], ['sales.id'], name=op.f('fk_inventory_transactions_sale_id_sales'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_inventory_transactions'))
    )
    op.create_index('ix_inventory_tx_org_created', 'inventory_transactions', ['organization_id', 'created_at'], unique=False)
    op.create_index('ix_inventory_tx_product_created', 'inventory_transactions', ['product_id', 'created_at'], unique=False)
    op.create_index('ix_inventory_tx_sale', 'inventory_transactions', ['sale_id'], unique=False)
    op.add_column('products', sa.Column('track_stock', sa.Boolean(), server_default=sa.text('false'), nullable=False))
    op.add_column('products', sa.Column('stock_quantity', sa.Numeric(precision=12, scale=3), server_default=sa.text('0'), nullable=False))
    op.add_column('products', sa.Column('reorder_level', sa.Numeric(precision=12, scale=3), nullable=True))


def downgrade() -> None:
    op.drop_column('products', 'reorder_level')
    op.drop_column('products', 'stock_quantity')
    op.drop_column('products', 'track_stock')
    op.drop_index('ix_inventory_tx_sale', table_name='inventory_transactions')
    op.drop_index('ix_inventory_tx_product_created', table_name='inventory_transactions')
    op.drop_index('ix_inventory_tx_org_created', table_name='inventory_transactions')
    op.drop_table('inventory_transactions')
