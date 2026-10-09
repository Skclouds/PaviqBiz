import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.payment import PaymentMethod
from app.schemas.payment import MethodTotal
from app.schemas.types import Money, MoneyIn
from app.schemas.validators import blank_to_none, clean_name

ExpenseAmountIn = Annotated[Decimal, Field(gt=0, le=Decimal("9999999999.99"), decimal_places=2)]
CATEGORY_MESSAGE = "Please enter a category name"


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)

    @field_validator("name")
    @classmethod
    def _clean(cls, value: str) -> str:
        return clean_name(value, CATEGORY_MESSAGE)


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    is_archived: bool


class ExpenseFields(BaseModel):
    payee: str | None = Field(default=None, max_length=120)
    reference: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=500)

    _blank = field_validator("payee", "reference", "notes", mode="before")(blank_to_none)


class ExpenseCreate(ExpenseFields):
    expense_date: date | None = None  # defaults to today (business timezone)
    category_id: uuid.UUID
    amount: ExpenseAmountIn
    gst_amount: MoneyIn = Decimal("0")
    payment_method: PaymentMethod = PaymentMethod.CASH

    @model_validator(mode="after")
    def _gst_within_amount(self) -> "ExpenseCreate":
        if self.gst_amount > self.amount:
            raise ValueError("GST can't be more than the amount")
        return self


class ExpenseUpdate(ExpenseFields):
    """PATCH. null for a required field (date, category, amount, method) means unchanged."""

    expense_date: date | None = None
    category_id: uuid.UUID | None = None
    amount: ExpenseAmountIn | None = None
    gst_amount: MoneyIn | None = None
    payment_method: PaymentMethod | None = None


class ExpenseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    expense_date: date
    category: CategoryOut
    amount: Money
    gst_amount: Money
    payee: str | None
    payment_method: PaymentMethod
    reference: str | None
    notes: str | None
    created_at: datetime


class ExpenseListParams(BaseModel):
    q: str | None = Field(default=None, max_length=100, description="Payee, notes or reference")
    category_id: uuid.UUID | None = None
    payment_method: PaymentMethod | None = None
    date_from: date | None = None
    date_to: date | None = None
    sort: Literal["-expense_date", "expense_date", "-amount", "amount"] = "-expense_date"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


class ExpenseSummaryParams(BaseModel):
    category_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None


class CategoryTotal(BaseModel):
    category_id: uuid.UUID
    name: str
    count: int
    total: Money


class ExpenseSummary(BaseModel):
    count: int
    total: Money
    gst_total: Money
    by_category: list[CategoryTotal]  # largest first
    by_method: list[MethodTotal]  # largest first
