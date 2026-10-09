"""The dashboard: one call, every section the caller may see.

A section the caller has no permission for is `null` (e.g. staff don't see business-wide
expenses or the cash-flow figure, since expenses can include salaries).
"""

import uuid
from datetime import date

from pydantic import BaseModel

from app.models.payment import PaymentMethod
from app.schemas.inventory import InventorySummary
from app.schemas.types import Money, Quantity
from app.utils.periods import Bucket, PeriodKey


class DashboardParams(BaseModel):
    period: PeriodKey = PeriodKey.MONTH


class PeriodOut(BaseModel):
    key: PeriodKey
    label: str
    date_from: date
    date_to: date
    previous_from: date
    previous_to: date
    bucket: Bucket


class SalesBlock(BaseModel):
    """Completed sales dated in the period (totals include GST)."""

    total: Money
    count: int
    average: Money
    previous_total: Money
    previous_count: int


class MethodAmount(BaseModel):
    method: PaymentMethod
    total: Money


class PaymentsBlock(BaseModel):
    """Non-voided payments received in the period, whatever the sale date."""

    received: Money
    count: int
    previous_received: Money
    by_method: list[MethodAmount]


class CategoryAmount(BaseModel):
    category_id: uuid.UUID
    name: str
    total: Money


class ExpensesBlock(BaseModel):
    total: Money
    count: int
    previous_total: Money
    top_categories: list[CategoryAmount]  # largest first, at most 5


class CashFlowBlock(BaseModel):
    """Money in (payments received) minus money out (expenses, and payments to suppliers for
    those who may see purchases) in the period."""

    cash_in: Money
    cash_out: Money
    expenses: Money
    paid_to_suppliers: Money | None  # None = not shown to this person
    net: Money
    previous_net: Money


class CustomerDue(BaseModel):
    customer_id: uuid.UUID | None  # None = walk-in sales
    name: str
    outstanding: Money
    overdue: Money


class DuesBlock(BaseModel):
    """All open dues, regardless of period: money is owed until it's paid."""

    outstanding: Money
    overdue: Money
    overdue_count: int
    top_customers: list[CustomerDue]  # most owed first, at most 5


class SupplierDue(BaseModel):
    supplier_id: uuid.UUID
    name: str
    owed: Money
    overdue: Money


class PayablesBlock(BaseModel):
    """What the business owes suppliers on completed bills, regardless of period."""

    owed: Money
    overdue: Money
    overdue_count: int
    top_suppliers: list[SupplierDue]  # most owed first, at most 5


class TopProduct(BaseModel):
    product_id: uuid.UUID | None  # None = custom (typed-in) item
    name: str
    unit: str | None
    quantity: Quantity
    revenue: Money  # before GST


class CustomersBlock(BaseModel):
    total_active: int
    new_in_period: int


class TrendPoint(BaseModel):
    start: date  # the day, or the first of the month
    sales: Money | None
    received: Money | None
    expenses: Money | None


class DashboardOut(BaseModel):
    period: PeriodOut
    sales: SalesBlock | None
    payments: PaymentsBlock | None
    expenses: ExpensesBlock | None
    cash_flow: CashFlowBlock | None
    dues: DuesBlock | None
    payables: PayablesBlock | None
    customers: CustomersBlock | None
    inventory: InventorySummary | None
    top_products: list[TopProduct] | None
    trend: list[TrendPoint]
