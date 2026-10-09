import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Numeric,
    String,
    false,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class ProductKind(StrEnum):
    PRODUCT = "PRODUCT"
    SERVICE = "SERVICE"


class Product(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """Something the business sells. Products can track stock (see InventoryTransaction)."""

    __tablename__ = "products"

    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[ProductKind] = mapped_column(
        Enum(ProductKind, native_enum=False, length=10, create_constraint=False),
        default=ProductKind.PRODUCT,
    )
    sku: Mapped[str | None] = mapped_column(String(40))
    unit: Mapped[str] = mapped_column(String(20), default="pcs")
    # Selling price before GST.
    price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    tax_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("0"))
    # What one unit costs the business (Phase 14), before GST when the business can claim GST
    # input credit. Weighted average over purchase bills for stock-tracked products, else the
    # latest bill's cost; owners can also set it by hand. None = not known (no gross profit).
    cost_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    hsn_code: Mapped[str | None] = mapped_column(String(8))
    description: Mapped[str | None] = mapped_column(String(500))
    # Stock: stock_quantity is the running balance of this product's inventory_transactions,
    # maintained only by InventoryService (under a row lock). It may go negative.
    track_stock: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    stock_quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), default=Decimal("0"), server_default=text("0")
    )
    # Low stock when stock_quantity <= reorder_level.
    reorder_level: Mapped[Decimal | None] = mapped_column(Numeric(12, 3))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None

    @property
    def is_low_stock(self) -> bool:
        return (
            self.track_stock
            and self.reorder_level is not None
            and self.stock_quantity <= self.reorder_level
        )

    @property
    def is_out_of_stock(self) -> bool:
        return self.track_stock and self.stock_quantity <= 0


Index("ix_products_org_name", Product.organization_id, func.lower(Product.name))
Index(
    "uq_products_org_sku_active",
    Product.organization_id,
    func.lower(Product.sku),
    unique=True,
    postgresql_where=text("sku IS NOT NULL AND archived_at IS NULL"),
)
