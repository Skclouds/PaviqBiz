"""suppliers and purchases

Suppliers, purchase bills (with lines and GST split), supplier payments; a cost price on products
and a cost snapshot on sale lines (for gross profit); purchase links and two new movement types
on the stock ledger (the movement column widens to 20 characters for PURCHASE_REVERSAL).

No backfill: existing products start with an unknown cost (NULL) and existing sale lines with no
cost, so gross profit only ever covers lines whose cost was known when they were sold.

Revision ID: 0013
Revises: 0012
Create Date: 2026-10-09 12:14:24.845879+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "suppliers",
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("phone", sa.String(length=20), nullable=True),
        sa.Column("email", sa.String(length=254), nullable=True),
        sa.Column("gstin", sa.String(length=15), nullable=True),
        sa.Column("address", sa.String(length=500), nullable=True),
        sa.Column("city", sa.String(length=80), nullable=True),
        sa.Column("state", sa.String(length=80), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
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
            name=op.f("fk_suppliers_created_by_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_suppliers_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_suppliers")),
    )
    op.create_index(
        "ix_suppliers_org_name",
        "suppliers",
        ["organization_id", sa.literal_column("lower(name)")],
        unique=False,
    )
    op.create_index(
        "uq_suppliers_org_gstin_active",
        "suppliers",
        ["organization_id", "gstin"],
        unique=True,
        postgresql_where=sa.text("gstin IS NOT NULL AND archived_at IS NULL"),
    )
    op.create_table(
        "purchases",
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("supplier_id", sa.Uuid(), nullable=False),
        sa.Column("bill_number", sa.String(length=30), nullable=True),
        sa.Column("bill_date", sa.Date(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column(
            "status",
            sa.Enum("COMPLETED", "CANCELLED", name="purchasestatus", native_enum=False, length=12),
            nullable=False,
        ),
        sa.Column("subtotal", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("discount_total", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("tax_total", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("total", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("amount_paid", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column(
            "supply_type",
            sa.Enum("INTRA", "INTER", name="supplytype", native_enum=False),
            nullable=False,
        ),
        sa.Column("supplier_gstin", sa.String(length=15), nullable=True),
        sa.Column("supplier_state_code", sa.String(length=2), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancel_reason", sa.String(length=300), nullable=True),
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
            name=op.f("fk_purchases_created_by_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_purchases_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["supplier_id"],
            ["suppliers.id"],
            name=op.f("fk_purchases_supplier_id_suppliers"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchases")),
        sa.UniqueConstraint("organization_id", "number", name=op.f("uq_purchases_organization_id")),
    )
    op.create_index(
        "ix_purchases_org_date", "purchases", ["organization_id", "bill_date"], unique=False
    )
    op.create_index(
        "ix_purchases_org_open",
        "purchases",
        ["organization_id", "due_date"],
        unique=False,
        postgresql_where=sa.text("status = 'COMPLETED' AND amount_paid < total"),
    )
    op.create_index(
        "ix_purchases_org_supplier_date",
        "purchases",
        ["organization_id", "supplier_id", "bill_date"],
        unique=False,
    )
    op.create_index(
        "uq_purchases_org_supplier_bill_number",
        "purchases",
        ["organization_id", "supplier_id", sa.literal_column("lower(bill_number)")],
        unique=True,
        postgresql_where=sa.text("bill_number IS NOT NULL AND status = 'COMPLETED'"),
    )
    op.create_table(
        "purchase_items",
        sa.Column("purchase_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("description", sa.String(length=200), nullable=False),
        sa.Column("unit", sa.String(length=20), nullable=True),
        sa.Column("hsn_code", sa.String(length=8), nullable=True),
        sa.Column("quantity", sa.Numeric(precision=12, scale=3), nullable=False),
        sa.Column("unit_cost", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("discount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("tax_rate", sa.Numeric(precision=5, scale=2), nullable=False),
        sa.Column("taxable_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("tax_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("cgst_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("sgst_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("igst_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("total", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_purchase_items_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_purchase_items_product_id_products"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["purchase_id"],
            ["purchases.id"],
            name=op.f("fk_purchase_items_purchase_id_purchases"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_items")),
    )
    op.create_index(
        "ix_purchase_items_org_product",
        "purchase_items",
        ["organization_id", "product_id"],
        unique=False,
    )
    op.create_index(
        "ix_purchase_items_purchase", "purchase_items", ["purchase_id", "position"], unique=False
    )
    op.create_table(
        "supplier_payments",
        sa.Column("purchase_id", sa.Uuid(), nullable=False),
        sa.Column("supplier_id", sa.Uuid(), nullable=False),
        sa.Column("payment_date", sa.Date(), nullable=False),
        sa.Column("amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column(
            "method",
            sa.Enum(
                "CASH",
                "UPI",
                "CARD",
                "BANK_TRANSFER",
                "CHEQUE",
                "OTHER",
                name="paymentmethod",
                native_enum=False,
                length=16,
            ),
            nullable=False,
        ),
        sa.Column("reference", sa.String(length=100), nullable=True),
        sa.Column("notes", sa.String(length=500), nullable=True),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("void_reason", sa.String(length=300), nullable=True),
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
            name=op.f("fk_supplier_payments_created_by_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_supplier_payments_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["purchase_id"],
            ["purchases.id"],
            name=op.f("fk_supplier_payments_purchase_id_purchases"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["supplier_id"],
            ["suppliers.id"],
            name=op.f("fk_supplier_payments_supplier_id_suppliers"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_supplier_payments")),
    )
    op.create_index(
        "ix_supplier_payments_org_date",
        "supplier_payments",
        ["organization_id", "payment_date"],
        unique=False,
    )
    op.create_index(
        "ix_supplier_payments_org_supplier",
        "supplier_payments",
        ["organization_id", "supplier_id"],
        unique=False,
    )
    op.create_index(
        "ix_supplier_payments_purchase", "supplier_payments", ["purchase_id"], unique=False
    )
    op.add_column("inventory_transactions", sa.Column("purchase_id", sa.Uuid(), nullable=True))
    op.alter_column(
        "inventory_transactions",
        "movement",
        existing_type=sa.String(length=16),
        type_=sa.String(length=20),
        existing_nullable=False,
    )
    op.create_index(
        "ix_inventory_tx_purchase", "inventory_transactions", ["purchase_id"], unique=False
    )
    op.create_foreign_key(
        op.f("fk_inventory_transactions_purchase_id_purchases"),
        "inventory_transactions",
        "purchases",
        ["purchase_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "products", sa.Column("cost_price", sa.Numeric(precision=12, scale=4), nullable=True)
    )
    op.add_column(
        "sale_items", sa.Column("unit_cost", sa.Numeric(precision=12, scale=4), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("sale_items", "unit_cost")
    op.drop_column("products", "cost_price")
    op.drop_constraint(
        op.f("fk_inventory_transactions_purchase_id_purchases"),
        "inventory_transactions",
        type_="foreignkey",
    )
    op.drop_index("ix_inventory_tx_purchase", table_name="inventory_transactions")
    # Keep the ledger's quantities (stock = sum of entries); only relabel the new movement types.
    op.execute(
        "UPDATE inventory_transactions SET movement = CASE movement "
        "WHEN 'PURCHASE' THEN 'RECEIVED' ELSE 'ADJUSTMENT' END "
        "WHERE movement IN ('PURCHASE', 'PURCHASE_REVERSAL')"
    )
    op.alter_column(
        "inventory_transactions",
        "movement",
        existing_type=sa.String(length=20),
        type_=sa.String(length=16),
        existing_nullable=False,
    )
    op.drop_column("inventory_transactions", "purchase_id")
    op.drop_index("ix_supplier_payments_purchase", table_name="supplier_payments")
    op.drop_index("ix_supplier_payments_org_supplier", table_name="supplier_payments")
    op.drop_index("ix_supplier_payments_org_date", table_name="supplier_payments")
    op.drop_table("supplier_payments")
    op.drop_index("ix_purchase_items_purchase", table_name="purchase_items")
    op.drop_index("ix_purchase_items_org_product", table_name="purchase_items")
    op.drop_table("purchase_items")
    op.drop_index(
        "uq_purchases_org_supplier_bill_number",
        table_name="purchases",
        postgresql_where=sa.text("bill_number IS NOT NULL AND status = 'COMPLETED'"),
    )
    op.drop_index("ix_purchases_org_supplier_date", table_name="purchases")
    op.drop_index(
        "ix_purchases_org_open",
        table_name="purchases",
        postgresql_where=sa.text("status = 'COMPLETED' AND amount_paid < total"),
    )
    op.drop_index("ix_purchases_org_date", table_name="purchases")
    op.drop_table("purchases")
    op.drop_index(
        "uq_suppliers_org_gstin_active",
        table_name="suppliers",
        postgresql_where=sa.text("gstin IS NOT NULL AND archived_at IS NULL"),
    )
    op.drop_index("ix_suppliers_org_name", table_name="suppliers")
    op.drop_table("suppliers")
