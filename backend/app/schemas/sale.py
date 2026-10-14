import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.sale import PaymentStatus, SaleStatus
from app.schemas.payment import InitialPaymentIn, PaymentOut
from app.schemas.types import Money, MoneyIn, Quantity, QuantityIn, TaxRateIn
from app.schemas.validators import blank_to_none, clean_hsn, clean_state_code
from app.utils.gst import SupplyType

MAX_ITEMS = 100


class SaleItemIn(BaseModel):
    """A line. With `product_id`, missing description/unit/price/GST are taken from the product.
    Without it, `description` and `unit_price` are required (an ad-hoc line)."""

    product_id: uuid.UUID | None = None
    description: str | None = Field(default=None, max_length=200)
    unit: str | None = Field(default=None, max_length=20)
    quantity: QuantityIn
    unit_price: MoneyIn | None = None
    discount: MoneyIn = Decimal("0")
    tax_rate: TaxRateIn | None = None
    # HSN (goods) / SAC (services). Omitted on a product line = the product's code.
    hsn_code: str | None = Field(default=None, max_length=8)

    _blank = field_validator("description", "unit", "hsn_code", mode="before")(blank_to_none)
    _hsn = field_validator("hsn_code")(clean_hsn)

    @model_validator(mode="after")
    def _ad_hoc_needs_details(self) -> "SaleItemIn":
        if self.product_id is None:
            if self.description is None:
                raise ValueError("Enter a description or choose a product")
            if self.unit_price is None:
                raise ValueError("Enter a price")
        return self


class SaleIn(BaseModel):
    """Create a sale, or replace an existing sale's contents (PUT)."""

    customer_id: uuid.UUID | None = None  # None = walk-in customer
    sale_date: date | None = None  # defaults to today (business timezone)
    due_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    # GST state code ("27"). Omitted = worked out from the customer and the business (see
    # app.utils.gst.default_place_of_supply); set it when, e.g., goods go to another state.
    place_of_supply: str | None = Field(default=None, min_length=2, max_length=2)
    items: list[SaleItemIn] = Field(min_length=1, max_length=MAX_ITEMS)
    # Create only: money taken at the counter. Ignored when editing a sale.
    payment: InitialPaymentIn | None = None

    _blank = field_validator("notes", "place_of_supply", mode="before")(blank_to_none)
    _state = field_validator("place_of_supply")(clean_state_code)

    @model_validator(mode="after")
    def _due_after_sale(self) -> "SaleIn":
        if self.due_date and self.sale_date and self.due_date < self.sale_date:
            raise ValueError("Due date can't be before the sale date")
        return self


class CancelSaleIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)

    @field_validator("reason")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 3:
            raise ValueError("Please give a short reason")
        return value


class SaleCustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    phone: str | None


class SaleItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID | None
    description: str
    unit: str | None
    quantity: Quantity
    unit_price: Money
    discount: Money
    tax_rate: Money
    taxable_amount: Money
    tax_amount: Money
    cgst_amount: Money
    sgst_amount: Money
    igst_amount: Money
    hsn_code: str | None
    total: Money


class PartySnapshot(BaseModel):
    """Seller or buyer details as printed on the invoice (fixed when the sale was saved)."""

    name: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    state_code: str | None = None
    gstin: str | None = None
    phone: str | None = None
    email: str | None = None


class InvoiceCheck(BaseModel):
    """Something to fix before sending the invoice (shown on the sale page, never blocking)."""

    model_config = ConfigDict(from_attributes=True)

    code: str
    message: str


class SaleSummaryOut(BaseModel):
    """A sale without its lines (for lists)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    number: int
    display_number: str
    invoice_number: str
    customer: SaleCustomerOut | None
    sale_date: date
    due_date: date | None
    status: SaleStatus
    payment_status: PaymentStatus
    is_overdue: bool
    total: Money
    amount_paid: Money
    balance_due: Money
    item_count: int
    created_at: datetime


class SaleOut(SaleSummaryOut):
    subtotal: Money
    discount_total: Money
    tax_total: Money
    notes: str | None
    cancelled_at: datetime | None
    cancel_reason: str | None
    items: list[SaleItemOut]
    payments: list[PaymentOut]
    # GST and invoice (Phase 12)
    place_of_supply: str | None
    place_of_supply_label: str | None
    supply_type: SupplyType
    state_tax_name: str  # "SGST" or "UTGST"
    cgst_total: Money
    sgst_total: Money
    igst_total: Money
    seller: PartySnapshot
    buyer: PartySnapshot | None
    invoice_title: str  # "Tax Invoice" (GST-registered business) or "Invoice"
    invoice_checks: list[InvoiceCheck]


class SalePreviewItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_id: uuid.UUID | None
    description: str
    unit: str | None
    quantity: Quantity
    unit_price: Money
    discount: Money
    tax_rate: Money
    taxable_amount: Money
    tax_amount: Money
    cgst_amount: Money
    sgst_amount: Money
    igst_amount: Money
    hsn_code: str | None
    total: Money


class SalePreviewOut(BaseModel):
    """What the sale would be if saved now, worked out by the same code that saves it (the
    Android app shows this before Confirm, so it never calculates GST itself). Nothing is saved:
    no number is used, no stock moves."""

    place_of_supply: str | None
    place_of_supply_label: str | None
    supply_type: SupplyType
    state_tax_name: str
    items: list[SalePreviewItemOut]
    subtotal: Money
    discount_total: Money
    tax_total: Money
    cgst_total: Money
    sgst_total: Money
    igst_total: Money
    total: Money


SalePaymentFilter = Literal["unpaid", "partial", "paid", "due", "overdue"]


class SaleListParams(BaseModel):
    q: str | None = Field(default=None, max_length=100, description="Sale number or customer")
    customer_id: uuid.UUID | None = None
    status: Literal["completed", "cancelled", "all"] = "completed"
    payment: SalePaymentFilter | None = Field(
        default=None,
        description="'due' = unpaid or partly paid; 'overdue' = due and past its due date",
    )
    date_from: date | None = None
    date_to: date | None = None
    sort: Literal["-sale_date", "sale_date", "-total", "total"] = "-sale_date"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


class SalesSummaryParams(BaseModel):
    customer_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None


class SalesTotals(BaseModel):
    """Completed (non-cancelled) sales only."""

    count: int
    total_sales: Money
    total_tax: Money
    amount_paid: Money
    outstanding: Money
    overdue: Money
    overdue_count: int
