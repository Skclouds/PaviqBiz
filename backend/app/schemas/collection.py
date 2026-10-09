import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.collection import FollowUpKind, PromiseOutcome, PromiseStatus
from app.schemas.types import Money
from app.schemas.validators import blank_to_none

PromiseAmountIn = Annotated[Decimal, Field(gt=0, le=Decimal("9999999999.99"), decimal_places=2)]


# ---- statement ------------------------------------------------------------------------------


class StatementParams(BaseModel):
    """Defaults: from the start of the financial year (1 April) to today."""

    date_from: date | None = None
    date_to: date | None = None


class StatementPdfParams(StatementParams):
    download: bool = False  # true = save the file instead of opening it


class StatementCustomer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    phone: str | None
    email: str | None
    gstin: str | None
    address: str | None
    city: str | None
    state: str | None


class StatementEntry(BaseModel):
    date: date
    kind: Literal["sale", "payment"]
    reference: str  # invoice number
    description: str
    sale_id: uuid.UUID
    debit: Money | None  # billed
    credit: Money | None  # received
    balance: Money  # running balance after this entry


class OpenInvoice(BaseModel):
    sale_id: uuid.UUID
    invoice_number: str
    sale_date: date
    due_date: date | None
    total: Money
    paid: Money
    balance: Money
    days_overdue: int | None  # None = no due date or not yet due


class Ageing(BaseModel):
    not_due: Money
    d1_30: Money
    d31_60: Money
    d61_90: Money
    over_90: Money


class StatementOut(BaseModel):
    customer: StatementCustomer
    date_from: date
    date_to: date
    as_of: date  # open invoices and ageing are as of this day (today)
    opening_balance: Money
    total_billed: Money
    total_received: Money
    closing_balance: Money
    entries: list[StatementEntry]
    open_invoices: list[OpenInvoice]
    ageing: Ageing
    outstanding: Money  # owed today, across all open invoices


# ---- promises and follow-ups ----------------------------------------------------------------


class PromiseIn(BaseModel):
    amount: PromiseAmountIn
    promised_date: date
    note: str | None = Field(default=None, max_length=300)

    _blank = field_validator("note", mode="before")(blank_to_none)


class ReasonIn(BaseModel):
    reason: str | None = Field(default=None, max_length=300)

    _blank = field_validator("reason", mode="before")(blank_to_none)


class PromiseOut(BaseModel):
    id: uuid.UUID
    customer_id: uuid.UUID
    amount: Money
    made_on: date
    promised_date: date
    note: str | None
    status: PromiseStatus
    outcome: PromiseOutcome
    paid_towards: Money  # received from made_on to promised_date (counts towards the promise)
    created_by_name: str | None
    created_at: datetime
    cancelled_at: datetime | None
    cancel_reason: str | None


class FollowUpIn(BaseModel):
    kind: FollowUpKind
    note: str | None = Field(default=None, max_length=500)

    _blank = field_validator("note", mode="before")(blank_to_none)


class FollowUpOut(BaseModel):
    id: uuid.UUID
    kind: FollowUpKind
    note: str | None
    created_by_name: str | None
    created_at: datetime


class CustomerCollectionsOut(BaseModel):
    """Everything the customer page's collections card needs."""

    customer_id: uuid.UUID
    outstanding: Money
    overdue: Money
    open_invoices: int
    overdue_invoices: int
    days_late: int | None  # of the oldest overdue invoice
    last_payment_date: date | None
    promise: PromiseOut | None  # the latest active promise
    promises: list[PromiseOut]  # latest 10, including cancelled ones
    followups: list[FollowUpOut]  # latest 20


# ---- reminders ------------------------------------------------------------------------------

ReminderTone = Literal["friendly", "firm"]


class ReminderParams(BaseModel):
    tone: ReminderTone = "friendly"


class ReminderOut(BaseModel):
    """A message the user reviews and sends themselves (PaviqBiz doesn't send it)."""

    tone: ReminderTone
    message: str
    phone: str | None
    # Digits for a WhatsApp click-to-chat link, when the phone is a full international number.
    whatsapp_number: str | None
    outstanding: Money
    overdue: Money


# ---- worklist -------------------------------------------------------------------------------

CollectionView = Literal["all", "overdue", "due_today", "promised", "broken"]


class CollectionListParams(BaseModel):
    view: CollectionView = "all"
    q: str | None = Field(default=None, max_length=100, description="Customer name or phone")
    sort: Literal["-overdue", "-outstanding", "-days_late", "name"] = "-overdue"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


class RowPromise(BaseModel):
    id: uuid.UUID
    amount: Money
    promised_date: date
    outcome: PromiseOutcome
    paid_towards: Money


class CollectionRow(BaseModel):
    customer_id: uuid.UUID
    name: str
    phone: str | None
    outstanding: Money
    overdue: Money
    open_invoices: int
    days_late: int | None
    last_payment_date: date | None
    last_followup_at: datetime | None
    last_followup_kind: FollowUpKind | None
    promise: RowPromise | None


class CollectionsSummary(BaseModel):
    """Customers who owe money on completed sales (walk-in sales aren't chased here)."""

    customers_owing: int
    outstanding: Money
    overdue: Money
    overdue_customers: int
    promised_pending: Money  # amounts still pending on unexpired promises
    promises_due_today: int
    promises_due_today_amount: Money
    broken_promises: int
