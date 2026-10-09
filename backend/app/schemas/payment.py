import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator

from app.models.payment import PaymentMethod
from app.schemas.types import Money
from app.schemas.validators import blank_to_none

PaymentAmountIn = Annotated[Decimal, Field(gt=0, le=Decimal("9999999999.99"), decimal_places=2)]


class PaymentIn(BaseModel):
    amount: PaymentAmountIn
    payment_date: date | None = None  # defaults to today (business timezone)
    method: PaymentMethod
    reference: str | None = Field(default=None, max_length=100, description="UPI ref, cheque no.")
    notes: str | None = Field(default=None, max_length=500)

    _blank = field_validator("reference", "notes", mode="before")(blank_to_none)


class InitialPaymentIn(BaseModel):
    """Payment taken at the counter while creating a sale. Amount defaults to the full total."""

    amount: PaymentAmountIn | None = None
    method: PaymentMethod
    reference: str | None = Field(default=None, max_length=100)

    _blank = field_validator("reference", mode="before")(blank_to_none)


class VoidPaymentIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)

    @field_validator("reason")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 3:
            raise ValueError("Please give a short reason")
        return value


class PaymentCustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    sale_id: uuid.UUID
    sale_display_number: str
    customer: PaymentCustomerOut | None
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


class PaymentListParams(BaseModel):
    q: str | None = Field(default=None, max_length=100, description="Customer, sale no. or ref")
    customer_id: uuid.UUID | None = None
    method: PaymentMethod | None = None
    date_from: date | None = None
    date_to: date | None = None
    include_voided: bool = False
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


class PaymentSummaryParams(BaseModel):
    customer_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None


class MethodTotal(BaseModel):
    method: PaymentMethod
    count: int
    total: Money


class PaymentsSummary(BaseModel):
    """Non-voided payments only."""

    count: int
    total: Money
    by_method: list[MethodTotal]
