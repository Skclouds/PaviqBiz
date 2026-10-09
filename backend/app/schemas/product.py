import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

from app.models.product import ProductKind
from app.schemas.types import Cost, CostIn, Money, MoneyIn, Quantity, StockQuantityIn, TaxRateIn
from app.schemas.validators import blank_to_none, clean_hsn, clean_name

NAME_MESSAGE = "Please enter a name"


class ProductFields(BaseModel):
    kind: ProductKind | None = None
    sku: str | None = Field(default=None, max_length=40)
    unit: str | None = Field(default=None, max_length=20)
    price: MoneyIn | None = None
    tax_rate: TaxRateIn | None = None
    hsn_code: str | None = Field(default=None, max_length=8)
    description: str | None = Field(default=None, max_length=500)
    track_stock: bool | None = None
    reorder_level: StockQuantityIn | None = None  # low-stock threshold; null = no alert
    # Owners only (purchases:manage). Usually maintained by purchase bills; null = unknown.
    cost_price: CostIn | None = None

    _blank = field_validator("sku", "unit", "hsn_code", "description", mode="before")(blank_to_none)
    _hsn = field_validator("hsn_code")(clean_hsn)


class ProductCreate(ProductFields):
    name: str = Field(min_length=2, max_length=120)
    kind: ProductKind = ProductKind.PRODUCT
    price: MoneyIn
    tax_rate: TaxRateIn = Decimal("0")
    unit: str | None = Field(default=None, max_length=20)
    track_stock: bool = False
    opening_stock: StockQuantityIn = Decimal("0")  # only used when track_stock is true

    @model_validator(mode="after")
    def _services_have_no_stock(self) -> "ProductCreate":
        if self.track_stock and self.kind == ProductKind.SERVICE:
            raise ValueError("Services don't have stock")
        return self

    @field_validator("unit")
    @classmethod
    def _default_unit(cls, value: str | None) -> str:
        return value or "pcs"

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return clean_name(value, NAME_MESSAGE)


class ProductUpdate(ProductFields):
    """PATCH. Optional text fields cleared with "" become null; for required fields (kind, unit,
    price, tax_rate) a null/blank value means "leave unchanged"."""

    name: str | None = Field(default=None, min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _name_not_cleared(cls, value: str | None) -> str:
        if value is None:
            raise ValueError(NAME_MESSAGE)
        return clean_name(value, NAME_MESSAGE)


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    kind: ProductKind
    sku: str | None
    unit: str
    price: Money
    tax_rate: Money
    hsn_code: str | None
    description: str | None
    track_stock: bool
    stock_quantity: Quantity
    reorder_level: Quantity | None
    # Only for people who may see purchase costs (owners); always null for staff.
    cost_price: Cost | None = None
    is_low_stock: bool
    is_out_of_stock: bool
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None


class ProductListParams(BaseModel):
    q: str | None = Field(default=None, max_length=100, description="Name or SKU")
    kind: ProductKind | None = None
    status: Literal["active", "archived", "all"] = "active"
    sort: Literal["name", "-name", "-created_at", "price", "-price"] = "name"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


def product_view(product: object, *, show_cost: bool) -> ProductOut:
    """ProductOut with the cost price hidden from people who may not see purchase costs."""
    out = ProductOut.model_validate(product)
    return out if show_cost else out.model_copy(update={"cost_price": None})
