"""Reports are returned as one generic table shape, so the frontend renders (and the API exports
as CSV) every report the same way. Cell values are pre-formatted: money as "1250.00" strings,
quantities as "12.5", dates as ISO strings, counts as integers."""

from datetime import date
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel


class ColumnType(StrEnum):
    TEXT = "text"
    MONEY = "money"
    NUMBER = "number"
    QUANTITY = "quantity"
    DATE = "date"
    MONTH = "month"  # ISO date of the 1st, shown as "Oct 2026"
    PERCENT = "percent"


class ReportColumn(BaseModel):
    key: str
    label: str
    type: ColumnType = ColumnType.TEXT
    summed: bool = True  # money/number columns are totalled unless this is False


Cell = str | int | None


class ReportOut(BaseModel):
    kind: str
    title: str
    date_from: date | None
    date_to: date | None
    group_by: str | None
    columns: list[ReportColumn]
    rows: list[dict[str, Cell]]
    totals: dict[str, Cell] | None
    notes: list[str]


class RangeParams(BaseModel):
    date_from: date
    date_to: date
    format: Literal["json", "csv"] = "json"


class SalesReportParams(RangeParams):
    group_by: Literal[
        "day",
        "month",
        "customer",
        "product",
        "profit",
        "gst_rate",
        "gst_b2b",
        "gst_b2c",
        "gst_hsn",
    ] = "day"


class PaymentsReportParams(RangeParams):
    group_by: Literal["day", "month", "method", "customer"] = "day"


class ExpensesReportParams(RangeParams):
    group_by: Literal["category", "month", "day", "method"] = "category"


class PurchasesReportParams(RangeParams):
    group_by: Literal["month", "day", "supplier", "item", "gst_rate", "gst_bills"] = "month"


class DuesReportParams(BaseModel):
    format: Literal["json", "csv"] = "json"
