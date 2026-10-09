"""Reporting periods for the dashboard (and later, reports).

Every period has a comparison period of the same shape ("this month so far" vs "last month up
to the same day"), and a trend range with a bucket size for the chart.
"""

import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from enum import StrEnum
from typing import Literal


class PeriodKey(StrEnum):
    TODAY = "today"
    WEEK = "week"  # last 7 days, including today
    MONTH = "month"  # this month so far
    LAST_MONTH = "last_month"
    YEAR = "year"  # this Indian financial year (1 April) so far


Bucket = Literal["day", "month"]


@dataclass(frozen=True)
class Period:
    key: PeriodKey
    label: str
    date_from: date
    date_to: date
    previous_from: date
    previous_to: date
    trend_from: date
    trend_to: date
    bucket: Bucket


def _shift_months(day: date, months: int) -> date:
    """Same day `months` later/earlier, clamped to the month's last day (31 Mar - 1 → 28/29 Feb)."""
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    month += 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def _month_start(day: date) -> date:
    return day.replace(day=1)


def _month_end(day: date) -> date:
    return day.replace(day=calendar.monthrange(day.year, day.month)[1])


def financial_year_start(day: date) -> date:
    """Indian financial year: 1 April – 31 March."""
    return date(day.year if day.month >= 4 else day.year - 1, 4, 1)


def resolve_period(key: PeriodKey, today: date) -> Period:
    if key is PeriodKey.TODAY:
        yesterday = today - timedelta(days=1)
        return Period(
            key, "Today", today, today, yesterday, yesterday,
            today - timedelta(days=6), today, "day",
        )  # fmt: skip
    if key is PeriodKey.WEEK:
        start = today - timedelta(days=6)
        return Period(
            key, "Last 7 days", start, today,
            start - timedelta(days=7), start - timedelta(days=1),
            start, today, "day",
        )  # fmt: skip
    if key is PeriodKey.MONTH:
        start = _month_start(today)
        prev_start = _shift_months(start, -1)
        return Period(
            key, "This month", start, today,
            prev_start, _shift_months(today, -1),
            start, today, "day",
        )  # fmt: skip
    if key is PeriodKey.LAST_MONTH:
        start = _shift_months(_month_start(today), -1)
        end = _month_end(start)
        prev_start = _shift_months(start, -1)
        return Period(
            key, "Last month", start, end,
            prev_start, _month_end(prev_start),
            start, end, "day",
        )  # fmt: skip
    start = financial_year_start(today)
    return Period(
        key, "This financial year", start, today,
        _shift_months(start, -12), _shift_months(today, -12),
        start, today, "month",
    )  # fmt: skip


def bucket_starts(period: Period) -> list[date]:
    """Every bucket in the trend range, so days/months with no activity still show as zero."""
    if period.bucket == "day":
        days = (period.trend_to - period.trend_from).days
        return [period.trend_from + timedelta(days=i) for i in range(days + 1)]
    months: list[date] = []
    current = _month_start(period.trend_from)
    while current <= period.trend_to:
        months.append(current)
        current = _shift_months(current, 1)
    return months
