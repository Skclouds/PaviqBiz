import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, UUIDPrimaryKeyMixin, utc_now
from app.models.product import Product
from app.models.user import User


class StockMovement(StrEnum):
    OPENING = "OPENING"  # stock on hand when tracking started
    RECEIVED = "RECEIVED"  # delivery in, recorded by hand (no purchase bill)
    PURCHASE = "PURCHASE"  # from a purchase bill's lines (Phase 14)
    PURCHASE_REVERSAL = "PURCHASE_REVERSAL"  # a purchase bill was edited or cancelled
    SALE = "SALE"  # sold (from a sale's lines)
    SALE_REVERSAL = "SALE_REVERSAL"  # a sale was edited or cancelled
    ADJUSTMENT = "ADJUSTMENT"  # physical count, damage, loss, own use…


class InventoryTransaction(UUIDPrimaryKeyMixin, OrganizationScopedMixin, Base):
    """Append-only stock ledger. For every product: stock_quantity == sum(quantity)."""

    __tablename__ = "inventory_transactions"
    __table_args__ = (
        Index("ix_inventory_tx_product_created", "product_id", "created_at"),
        Index("ix_inventory_tx_org_created", "organization_id", "created_at"),
        Index("ix_inventory_tx_sale", "sale_id"),
        Index("ix_inventory_tx_purchase", "purchase_id"),
    )

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    movement: Mapped[StockMovement] = mapped_column(
        Enum(StockMovement, native_enum=False, length=20, create_constraint=False)
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3))  # signed: + in, - out
    balance_after: Mapped[Decimal] = mapped_column(Numeric(12, 3))
    reason: Mapped[str | None] = mapped_column(String(200))
    sale_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sales.id", ondelete="SET NULL"))
    purchase_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchases.id", ondelete="SET NULL")
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    product: Mapped[Product] = relationship(lazy="joined")
    created_by: Mapped[User | None] = relationship(lazy="joined")
