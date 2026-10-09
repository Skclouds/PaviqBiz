import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.inventory import StockMovement
from app.schemas.product import ProductOut
from app.schemas.types import Quantity, StockQuantityIn
from app.schemas.validators import blank_to_none


class StockAdjustIn(BaseModel):
    """add = stock received; remove = damaged / lost / used; set = physical count."""

    mode: Literal["add", "remove", "set"]
    quantity: StockQuantityIn
    reason: str | None = Field(default=None, max_length=200)

    _blank = field_validator("reason", mode="before")(blank_to_none)

    @model_validator(mode="after")
    def _positive_for_add_remove(self) -> "StockAdjustIn":
        if self.mode != "set" and self.quantity <= 0:
            raise ValueError("Quantity must be more than 0")
        return self


class InventoryTransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    movement: StockMovement
    quantity: Quantity
    balance_after: Quantity
    reason: str | None
    sale_id: uuid.UUID | None
    purchase_id: uuid.UUID | None = None
    created_by_name: str | None = None
    created_at: datetime


class InventoryListParams(BaseModel):
    q: str | None = Field(default=None, max_length=100, description="Name or SKU")
    status: Literal["all", "low", "out"] = "all"
    sort: Literal["name", "stock", "-stock"] = "name"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=50, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


class InventorySummary(BaseModel):
    tracked: int
    low_stock: int
    out_of_stock: int


class AdjustResult(BaseModel):
    product: ProductOut
    transaction: InventoryTransactionOut | None  # None when a count matched the stock
