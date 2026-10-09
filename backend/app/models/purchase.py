"""Purchase bills from suppliers and the payments made against them (Phase 14)."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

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
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.payment import PaymentMethod
from app.models.sale import PaymentStatus
from app.models.supplier import Supplier
from app.utils.gst import SupplyType
from app.utils.money import business_today

MONEY = Numeric(12, 2)
PURCHASE_PREFIX = "P-"


class PurchaseStatus(StrEnum):
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class Purchase(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """A supplier's bill, as entered by the business. Its lines bring stock in and set costs."""

    __tablename__ = "purchases"
    __table_args__ = (
        UniqueConstraint("organization_id", "number"),
        Index("ix_purchases_org_date", "organization_id", "bill_date"),
        Index("ix_purchases_org_supplier_date", "organization_id", "supplier_id", "bill_date"),
        Index(
            "ix_purchases_org_open",
            "organization_id",
            "due_date",
            postgresql_where=text("status = 'COMPLETED' AND amount_paid < total"),
        ),
    )

    number: Mapped[int] = mapped_column(Integer)  # per-business running number (P-0001)
    supplier_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("suppliers.id", ondelete="RESTRICT"))
    bill_number: Mapped[str | None] = mapped_column(String(30))  # the supplier's invoice number
    bill_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[PurchaseStatus] = mapped_column(
        Enum(PurchaseStatus, native_enum=False, length=12, create_constraint=False),
        default=PurchaseStatus.COMPLETED,
    )
    # Sums of the rounded line amounts (see app.utils.money), like sales.
    subtotal: Mapped[Decimal] = mapped_column(MONEY)
    discount_total: Mapped[Decimal] = mapped_column(MONEY)
    tax_total: Mapped[Decimal] = mapped_column(MONEY)  # GST paid (input tax)
    total: Mapped[Decimal] = mapped_column(MONEY)
    amount_paid: Mapped[Decimal] = mapped_column(MONEY, default=Decimal("0"))
    # GST treatment, fixed when saved: supplier's state vs the business's state.
    supply_type: Mapped[SupplyType] = mapped_column(
        Enum(SupplyType, native_enum=False, length=5, create_constraint=False),
        default=SupplyType.INTRA,
    )
    supplier_gstin: Mapped[str | None] = mapped_column(String(15))
    supplier_state_code: Mapped[str | None] = mapped_column(String(2))
    notes: Mapped[str | None] = mapped_column(Text)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(300))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    supplier: Mapped[Supplier] = relationship(lazy="joined")
    items: Mapped[list["PurchaseItem"]] = relationship(
        back_populates="purchase",
        cascade="all, delete-orphan",
        order_by="PurchaseItem.position",
        lazy="selectin",
    )
    payments: Mapped[list["SupplierPayment"]] = relationship(
        back_populates="purchase",
        order_by="(SupplierPayment.payment_date, SupplierPayment.created_at)",
        lazy="select",
    )

    @property
    def display_number(self) -> str:
        return f"{PURCHASE_PREFIX}{self.number:04d}"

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
    def item_count(self) -> int:
        return len(self.items)

    @property
    def balance_due(self) -> Decimal:
        if self.status == PurchaseStatus.CANCELLED:
            return Decimal("0.00")
        return max(self.total - self.amount_paid, Decimal("0.00"))

    @property
    def is_overdue(self) -> bool:
        return (
            self.status == PurchaseStatus.COMPLETED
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


# The same supplier bill can't be entered twice (cancelled bills don't count).
Index(
    "uq_purchases_org_supplier_bill_number",
    Purchase.organization_id,
    Purchase.supplier_id,
    func.lower(Purchase.bill_number),
    unique=True,
    postgresql_where=text("bill_number IS NOT NULL AND status = 'COMPLETED'"),
)


class PurchaseItem(UUIDPrimaryKeyMixin, OrganizationScopedMixin, Base):
    __tablename__ = "purchase_items"
    __table_args__ = (
        Index("ix_purchase_items_purchase", "purchase_id", "position"),
        Index("ix_purchase_items_org_product", "organization_id", "product_id"),
    )

    purchase_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("purchases.id", ondelete="CASCADE"))
    product_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("products.id", ondelete="SET NULL")
    )
    position: Mapped[int] = mapped_column(Integer)
    description: Mapped[str] = mapped_column(String(200))
    unit: Mapped[str | None] = mapped_column(String(20))
    hsn_code: Mapped[str | None] = mapped_column(String(8))
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3))
    unit_cost: Mapped[Decimal] = mapped_column(MONEY)  # rate on the bill, before GST
    discount: Mapped[Decimal] = mapped_column(MONEY)
    tax_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    taxable_amount: Mapped[Decimal] = mapped_column(MONEY)
    tax_amount: Mapped[Decimal] = mapped_column(MONEY)
    cgst_amount: Mapped[Decimal] = mapped_column(MONEY)
    sgst_amount: Mapped[Decimal] = mapped_column(MONEY)
    igst_amount: Mapped[Decimal] = mapped_column(MONEY)
    total: Mapped[Decimal] = mapped_column(MONEY)

    purchase: Mapped[Purchase] = relationship(back_populates="items")


class SupplierPayment(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """Money paid to a supplier against a bill. Voided (kept with a reason), never deleted."""

    __tablename__ = "supplier_payments"
    __table_args__ = (
        Index("ix_supplier_payments_org_date", "organization_id", "payment_date"),
        Index("ix_supplier_payments_purchase", "purchase_id"),
        Index("ix_supplier_payments_org_supplier", "organization_id", "supplier_id"),
    )

    purchase_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("purchases.id", ondelete="RESTRICT"))
    supplier_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("suppliers.id", ondelete="RESTRICT"))
    payment_date: Mapped[date] = mapped_column(Date)
    amount: Mapped[Decimal] = mapped_column(MONEY)
    method: Mapped[PaymentMethod] = mapped_column(
        Enum(PaymentMethod, native_enum=False, length=16, create_constraint=False)
    )
    reference: Mapped[str | None] = mapped_column(String(100))
    notes: Mapped[str | None] = mapped_column(String(500))
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    void_reason: Mapped[str | None] = mapped_column(String(300))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    purchase: Mapped[Purchase] = relationship(back_populates="payments", lazy="joined")

    @property
    def is_voided(self) -> bool:
        return self.voided_at is not None

    @property
    def purchase_display_number(self) -> str:
        return self.purchase.display_number
