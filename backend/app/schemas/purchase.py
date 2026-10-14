import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

from app.models.payment import PaymentMethod
from app.models.purchase import PurchaseStatus
from app.models.sale import PaymentStatus
from app.schemas.payment import PaymentAmountIn
from app.schemas.types import Money, MoneyIn, Quantity, QuantityIn, TaxRateIn
from app.schemas.validators import blank_to_none, clean_hsn
from app.utils.gst import SupplyType

MAX_ITEMS = 100


class PurchaseItemIn(BaseModel):
    """A bill line. With `product_id`, missing description/unit/GST rate/HSN are taken from the
    product and the quantity comes into stock. Without it (e.g. packing charges), `description`
    is required and nothing comes into stock. The rate is always as printed on the bill."""

    product_id: uuid.UUID | None = None
    description: str | None = Field(default=None, max_length=200)
    unit: str | None = Field(default=None, max_length=20)
    quantity: QuantityIn
    unit_cost: MoneyIn  # rate per unit before GST, as on the supplier's bill
    discount: MoneyIn = Decimal("0")
    tax_rate: TaxRateIn | None = None
    hsn_code: str | None = Field(default=None, max_length=8)

    _blank = field_validator("description", "unit", "hsn_code", mode="before")(blank_to_none)
    _hsn = field_validator("hsn_code")(clean_hsn)

    @model_validator(mode="after")
    def _ad_hoc_needs_description(self) -> "PurchaseItemIn":
        if self.product_id is None and self.description is None:
            raise ValueError("Enter a description or choose a product")
        return self


class PurchasePaymentIn(BaseModel):
    """Paid when the bill was entered. Amount defaults to the full total."""

    amount: PaymentAmountIn | None = None
    method: PaymentMethod
    reference: str | None = Field(default=None, max_length=100)

    _blank = field_validator("reference", mode="before")(blank_to_none)


class PurchaseIn(BaseModel):
    """Record a supplier's bill, or replace an unpaid bill's contents (PUT)."""

    supplier_id: uuid.UUID
    bill_number: str | None = Field(default=None, max_length=30)
    bill_date: date | None = None  # defaults to today (business timezone)
    due_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    items: list[PurchaseItemIn] = Field(min_length=1, max_length=MAX_ITEMS)
    payment: PurchasePaymentIn | None = None  # create only; ignored when editing

    _blank = field_validator("bill_number", "notes", mode="before")(blank_to_none)

    @field_validator("bill_number")
    @classmethod
    def _clean_bill_number(cls, value: str | None) -> str | None:
        return " ".join(value.split()) if value else value

    @model_validator(mode="after")
    def _due_after_bill(self) -> "PurchaseIn":
        if self.due_date and self.bill_date and self.due_date < self.bill_date:
            raise ValueError("Due date can't be before the bill date")
        return self


class CancelPurchaseIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)

    @field_validator("reason")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 3:
            raise ValueError("Please give a short reason")
        return value


class SupplierPaymentIn(BaseModel):
    amount: PaymentAmountIn
    payment_date: date | None = None  # defaults to today (business timezone)
    method: PaymentMethod
    reference: str | None = Field(default=None, max_length=100, description="UTR, cheque no.")
    notes: str | None = Field(default=None, max_length=500)

    _blank = field_validator("reference", "notes", mode="before")(blank_to_none)


class PurchaseSupplierOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    gstin: str | None


class PurchaseItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID | None
    description: str
    unit: str | None
    hsn_code: str | None
    quantity: Quantity
    unit_cost: Money
    discount: Money
    tax_rate: Money
    taxable_amount: Money
    tax_amount: Money
    cgst_amount: Money
    sgst_amount: Money
    igst_amount: Money
    total: Money


class SupplierPaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    purchase_id: uuid.UUID
    purchase_display_number: str
    supplier_id: uuid.UUID
    payment_date: date
    amount: Money
    method: PaymentMethod
    reference: str | None
    notes: str | None
    voided_at: datetime | None
    void_reason: str | None
    created_at: datetime

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_voided(self) -> bool:
        return self.voided_at is not None


class PurchaseSummaryOut(BaseModel):
    """A bill without its lines (for lists)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    number: int
    display_number: str
    bill_number: str | None
    supplier: PurchaseSupplierOut
    bill_date: date
    due_date: date | None
    status: PurchaseStatus
    payment_status: PaymentStatus
    is_overdue: bool
    tax_total: Money
    total: Money
    amount_paid: Money
    balance_due: Money
    item_count: int
    created_at: datetime


class PurchaseOut(PurchaseSummaryOut):
    subtotal: Money
    discount_total: Money
    supply_type: SupplyType
    supplier_gstin: str | None
    supplier_state_code: str | None
    cgst_total: Money
    sgst_total: Money
    igst_total: Money
    notes: str | None
    cancelled_at: datetime | None
    cancel_reason: str | None
    items: list[PurchaseItemOut]
    payments: list[SupplierPaymentOut]


class PurchasePreviewItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_id: uuid.UUID | None
    description: str
    unit: str | None
    quantity: Quantity
    unit_cost: Money
    discount: Money
    tax_rate: Money
    taxable_amount: Money
    tax_amount: Money
    cgst_amount: Money
    sgst_amount: Money
    igst_amount: Money
    total: Money


class PurchasePreviewOut(BaseModel):
    """What the bill would be if saved now, from the same code that saves it (Android app).
    Nothing is saved: no number, no stock in, no cost change."""

    supply_type: SupplyType
    items: list[PurchasePreviewItemOut]
    subtotal: Money
    discount_total: Money
    tax_total: Money
    cgst_total: Money
    sgst_total: Money
    igst_total: Money
    total: Money


class PurchaseListParams(BaseModel):
    q: str | None = Field(
        default=None, max_length=100, description="P-number, bill no. or supplier"
    )
    supplier_id: uuid.UUID | None = None
    status: Literal["completed", "cancelled", "all"] = "completed"
    payment: Literal["unpaid", "partial", "paid", "due", "overdue"] | None = None
    date_from: date | None = None
    date_to: date | None = None
    sort: Literal["-bill_date", "bill_date", "-total", "total"] = "-bill_date"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


class PurchaseTotals(BaseModel):
    """Completed bills matching the filters (supplier, dates)."""

    count: int
    total: Money
    tax: Money
    paid: Money
    balance_due: Money
    overdue: Money
    overdue_count: int


class PurchaseTotalsParams(BaseModel):
    supplier_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None
