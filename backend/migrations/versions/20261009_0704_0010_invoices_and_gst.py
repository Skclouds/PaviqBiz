"""invoices and gst

Invoice settings per business; on every sale its invoice number, place of supply, supply type and
seller/buyer snapshot; on every line its HSN/SAC and CGST/SGST/IGST split.

Backfill for existing sales (totals are never changed):
- invoice_number = 'S-' + number padded to 4 digits (what the app has always shown);
- place of supply = customer's GSTIN state, else customer's state, else the business's state;
- supply type = INTER when that differs from the business's state, else INTRA;
- each line's existing GST is split: intra-state CGST = half (rounded), SGST = the rest;
  inter-state all IGST. HSN comes from the line's product, where there is one;
- snapshots = the business's and customer's current details.

Revision ID: 0010
Revises: 0009
Create Date: 2026-10-09 07:04:09.122096+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# GST state codes (a frozen copy of app/utils/gst.py, so this migration never changes).
STATES = """(VALUES
    ('01', 'jammu and kashmir'),
    ('02', 'himachal pradesh'),
    ('03', 'punjab'),
    ('04', 'chandigarh'),
    ('05', 'uttarakhand'),
    ('06', 'haryana'),
    ('07', 'delhi'),
    ('08', 'rajasthan'),
    ('09', 'uttar pradesh'),
    ('10', 'bihar'),
    ('11', 'sikkim'),
    ('12', 'arunachal pradesh'),
    ('13', 'nagaland'),
    ('14', 'manipur'),
    ('15', 'mizoram'),
    ('16', 'tripura'),
    ('17', 'meghalaya'),
    ('18', 'assam'),
    ('19', 'west bengal'),
    ('20', 'jharkhand'),
    ('21', 'odisha'),
    ('22', 'chhattisgarh'),
    ('23', 'madhya pradesh'),
    ('24', 'gujarat'),
    ('26', 'dadra and nagar haveli and daman and diu'),
    ('27', 'maharashtra'),
    ('29', 'karnataka'),
    ('30', 'goa'),
    ('31', 'lakshadweep'),
    ('32', 'kerala'),
    ('33', 'tamil nadu'),
    ('34', 'puducherry'),
    ('35', 'andaman and nicobar islands'),
    ('36', 'telangana'),
    ('37', 'andhra pradesh'),
    ('38', 'ladakh')
) AS s(code, name)"""


def _code_for_state(column: str) -> str:
    return f"(SELECT s.code FROM {STATES} WHERE s.name = lower(btrim({column})))"


def _code_for_gstin(column: str) -> str:
    return f"(SELECT s.code FROM {STATES} WHERE s.code = substring({column} FROM 1 FOR 2))"


def upgrade() -> None:
    op.add_column(
        "organizations",
        sa.Column("invoice_prefix", sa.String(length=8), server_default=sa.text("'S-'"), nullable=False),
    )
    op.add_column("organizations", sa.Column("bank_details", sa.String(length=500), nullable=True))
    op.add_column("organizations", sa.Column("invoice_terms", sa.Text(), nullable=True))

    money = sa.Numeric(precision=12, scale=2)
    for column in ("cgst_amount", "sgst_amount", "igst_amount"):
        op.add_column("sale_items", sa.Column(column, money, server_default="0", nullable=False))
    op.add_column("sale_items", sa.Column("hsn_code", sa.String(length=8), nullable=True))

    op.add_column("sales", sa.Column("invoice_number", sa.String(length=16), nullable=True))
    op.add_column("sales", sa.Column("place_of_supply", sa.String(length=2), nullable=True))
    op.add_column(
        "sales",
        sa.Column(
            "supply_type",
            sa.Enum("INTRA", "INTER", name="supplytype", native_enum=False),
            server_default=sa.text("'INTRA'"),
            nullable=False,
        ),
    )
    op.add_column(
        "sales",
        sa.Column(
            "seller_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )
    op.add_column(
        "sales", sa.Column("buyer_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=True)
    )

    # ---- backfill existing sales ---------------------------------------------------------------
    op.execute("UPDATE sales SET invoice_number = 'S-' || lpad(number::text, 4, '0')")
    op.alter_column("sales", "invoice_number", nullable=False)
    op.create_unique_constraint(
        "uq_sales_org_invoice_number", "sales", ["organization_id", "invoice_number"]
    )
    seller_code = f"COALESCE({_code_for_gstin('o.gstin')}, {_code_for_state('o.state')})"
    op.execute(
        f"""
        UPDATE sales AS sa SET
          seller_snapshot = (
            SELECT jsonb_build_object(
              'name', o.name, 'address', o.address, 'city', o.city, 'state', o.state,
              'state_code', {seller_code}, 'gstin', o.gstin, 'phone', o.phone, 'email', o.email)
            FROM organizations AS o WHERE o.id = sa.organization_id
          ),
          buyer_snapshot = (
            SELECT jsonb_build_object(
              'name', c.name, 'address', c.address, 'city', c.city, 'state', c.state,
              'state_code', {_code_for_state('c.state')}, 'gstin', c.gstin,
              'phone', c.phone, 'email', c.email)
            FROM customers AS c WHERE c.id = sa.customer_id
          )
        """
    )
    op.execute(
        f"""
        UPDATE sales SET place_of_supply = COALESCE(
          {_code_for_gstin("buyer_snapshot->>'gstin'")},
          buyer_snapshot->>'state_code',
          seller_snapshot->>'state_code'
        )
        """
    )
    op.execute(
        """
        UPDATE sales SET supply_type = 'INTER'
        WHERE place_of_supply IS NOT NULL
          AND seller_snapshot->>'state_code' IS NOT NULL
          AND place_of_supply <> seller_snapshot->>'state_code'
        """
    )
    op.execute(
        """
        UPDATE sale_items AS si SET
          cgst_amount = CASE WHEN sa.supply_type = 'INTRA' THEN round(si.tax_amount / 2, 2) ELSE 0 END,
          sgst_amount = CASE WHEN sa.supply_type = 'INTRA'
                             THEN si.tax_amount - round(si.tax_amount / 2, 2) ELSE 0 END,
          igst_amount = CASE WHEN sa.supply_type = 'INTER' THEN si.tax_amount ELSE 0 END,
          hsn_code = (SELECT p.hsn_code FROM products AS p WHERE p.id = si.product_id)
        FROM sales AS sa
        WHERE sa.id = si.sale_id
        """
    )


def downgrade() -> None:
    op.drop_constraint("uq_sales_org_invoice_number", "sales", type_="unique")
    for column in ("buyer_snapshot", "seller_snapshot", "supply_type", "place_of_supply", "invoice_number"):
        op.drop_column("sales", column)
    for column in ("hsn_code", "igst_amount", "sgst_amount", "cgst_amount"):
        op.drop_column("sale_items", column)
    for column in ("invoice_terms", "bank_details", "invoice_prefix"):
        op.drop_column("organizations", column)
