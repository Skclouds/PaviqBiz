import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import TYPE_CHECKING

from sqlalchemy import (
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.customer import Customer
from app.utils.gst import SupplyType, state_label, state_tax_name
from app.utils.money import business_today

if TYPE_CHECKING:
    from app.models.payment import Payment
    from app.utils.invoice_rules import Check

MONEY = Numeric(12, 2)


class SaleStatus(StrEnum):
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class PaymentStatus(StrEnum):
    UNPAID = "UNPAID"
    PARTIAL = "PARTIAL"
    PAID = "PAID"


class Sale(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    __tablename__ = "sales"
    __table_args__ = (
        UniqueConstraint("organization_id", "number"),
        UniqueConstraint("organization_id", "invoice_number", name="uq_sales_org_invoice_number"),
        Index("ix_sales_org_date", "organization_id", "sale_date"),
        Index("ix_sales_org_customer_date", "organization_id", "customer_id", "sale_date"),
        # Open dues (dashboard, overdue lists, dues report): small, since most sales get paid.
        Index(
            "ix_sales_org_open_dues",
            "organization_id",
            "due_date",
            postgresql_where=text("status = 'COMPLETED' AND amount_paid < total"),
        ),
    )

    # Per-business running number, and the invoice number printed for it (prefix + number,
    # fixed when the sale is created, e.g. S-0001). Unique per business, at most 16 characters.
    number: Mapped[int] = mapped_column(Integer)
    invoice_number: Mapped[str] = mapped_column(String(16))
    customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT")
    )
    sale_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[SaleStatus] = mapped_column(
        Enum(SaleStatus, native_enum=False, length=12, create_constraint=False),
        default=SaleStatus.COMPLETED,
    )
    # Stored totals = sums of the rounded line amounts (see app.utils.money).
    subtotal: Mapped[Decimal] = mapped_column(MONEY)  # before discount and tax
    discount_total: Mapped[Decimal] = mapped_column(MONEY)
    tax_total: Mapped[Decimal] = mapped_column(MONEY)
    total: Mapped[Decimal] = mapped_column(MONEY)
    # GST treatment, fixed when the sale is saved (Phase 12): place of supply as a GST state
    # code ("27"), and whether that's the business's own state (CGST + SGST/UTGST) or not (IGST).
    place_of_supply: Mapped[str | None] = mapped_column(String(2))
    supply_type: Mapped[SupplyType] = mapped_column(
        Enum(SupplyType, native_enum=False, length=5, create_constraint=False),
        default=SupplyType.INTRA,
        server_default=text("'INTRA'"),
    )
    # The seller's and buyer's details as they were when the sale was saved, so editing the
    # business or customer later never changes an invoice already issued.
    seller_snapshot: Mapped[dict[str, str | None]] = mapped_column(JSONB, default=dict)
    buyer_snapshot: Mapped[dict[str, str | None] | None] = mapped_column(JSONB)
    # Maintained by payments (Phase 5).
    amount_paid: Mapped[Decimal] = mapped_column(MONEY, default=Decimal("0"))
    notes: Mapped[str | None] = mapped_column(Text)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(300))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    customer: Mapped[Customer | None] = relationship(lazy="joined")
    items: Mapped[list["SaleItem"]] = relationship(
        back_populates="sale",
        cascade="all, delete-orphan",
        order_by="SaleItem.position",
        lazy="selectin",
    )
    # Loaded only where needed (sale detail), not for lists.
    payments: Mapped[list["Payment"]] = relationship(
        back_populates="sale",
        order_by="(Payment.payment_date, Payment.created_at)",
        lazy="select",
    )

    @property
    def display_number(self) -> str:
        return self.invoice_number

    @property
    def cgst_total(self) -> Decimal:
        return sum((i.cgst_amount for i in self.items), Decimal("0.00"))

    @property
    def sgst_total(self) -> Decimal:
        return sum((i.sgst_amount for i in self.items), Decimal("0.00"))

    @property
    def igst_total(self) -> Decimal:
        return sum((i.igst_amount for i in self.items), Decimal("0.00"))

    @property
    def state_tax_name(self) -> str:
        return state_tax_name(self.place_of_supply)

    @property
    def place_of_supply_label(self) -> str | None:
        return state_label(self.place_of_supply)

    @property
    def seller(self) -> dict[str, str | None]:
        return self.seller_snapshot or {}

    @property
    def buyer(self) -> dict[str, str | None] | None:
        return self.buyer_snapshot

    @property
    def invoice_title(self) -> str:
        from app.utils.invoice_rules import invoice_title

        return invoice_title(self)

    @property
    def invoice_checks(self) -> list["Check"]:
        from app.utils.invoice_rules import invoice_checks

        return invoice_checks(self)

    @property
    def item_count(self) -> int:
        return len(self.items)

    @property
    def balance_due(self) -> Decimal:
        if self.status == SaleStatus.CANCELLED:
            return Decimal("0.00")
        return max(self.total - self.amount_paid, Decimal("0.00"))

    @property
    def is_overdue(self) -> bool:
        """Past its due date with money still owed."""
        return (
            self.status == SaleStatus.COMPLETED
            and self.due_date is not None
            and self.due_date < business_today()
            and self.amount_paid < self.total
        )

    @property
    def payment_status(self) -> PaymentStatus:
        if self.amount_paid <= 0 and self.total > 0:
            return PaymentStatus.UNPAID
        if self.amount_paid < self.total:
            return PaymentStatus.PARTIAL
        return PaymentStatus.PAID


class SaleItem(UUIDPrimaryKeyMixin, OrganizationScopedMixin, Base):
    """A line on a sale. Name, price and GST are copied from the product at the time of sale, so
    later product edits never change past sales."""

    __tablename__ = "sale_items"
    __table_args__ = (
        Index("ix_sale_items_sale", "sale_id", "position"),
        Index("ix_sale_items_org_product", "organization_id", "product_id"),
    )

    sale_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sales.id", ondelete="CASCADE"))
    product_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("products.id", ondelete="SET NULL")
    )
    position: Mapped[int] = mapped_column(Integer)
    description: Mapped[str] = mapped_column(String(200))
    unit: Mapped[str | None] = mapped_column(String(20))
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3))
    unit_price: Mapped[Decimal] = mapped_column(MONEY)
    discount: Mapped[Decimal] = mapped_column(MONEY)
    tax_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    taxable_amount: Mapped[Decimal] = mapped_column(MONEY)
    tax_amount: Mapped[Decimal] = mapped_column(MONEY)
    # tax_amount split by GST component (Phase 12): cgst + sgst + igst == tax_amount.
    cgst_amount: Mapped[Decimal] = mapped_column(MONEY, default=Decimal("0"), server_default="0")
    sgst_amount: Mapped[Decimal] = mapped_column(MONEY, default=Decimal("0"), server_default="0")
    igst_amount: Mapped[Decimal] = mapped_column(MONEY, default=Decimal("0"), server_default="0")
    total: Mapped[Decimal] = mapped_column(MONEY)
    hsn_code: Mapped[str | None] = mapped_column(String(8))  # HSN (goods) / SAC (services)
    # The product's cost price when the line was saved (Phase 14), for gross profit. None for
    # typed-in lines and products whose cost wasn't known: those lines are left out of profit.
    unit_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))

    sale: Mapped[Sale] = relationship(back_populates="items")
