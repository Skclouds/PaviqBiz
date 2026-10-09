from datetime import date

import pytest

from app.utils.periods import PeriodKey, bucket_starts, financial_year_start, resolve_period


def span(key: PeriodKey, today: date) -> tuple[date, date, date, date]:
    p = resolve_period(key, today)
    return p.date_from, p.date_to, p.previous_from, p.previous_to


def test_today_and_week() -> None:
    today = date(2026, 10, 9)
    assert span(PeriodKey.TODAY, today) == (today, today, date(2026, 10, 8), date(2026, 10, 8))
    # "Today" still charts the last 7 days.
    assert len(bucket_starts(resolve_period(PeriodKey.TODAY, today))) == 7
    assert span(PeriodKey.WEEK, today) == (
        date(2026, 10, 3), today, date(2026, 9, 26), date(2026, 10, 2),
    )  # fmt: skip


def test_month_to_date_compares_with_the_same_days_last_month() -> None:
    assert span(PeriodKey.MONTH, date(2026, 10, 9)) == (
        date(2026, 10, 1), date(2026, 10, 9), date(2026, 9, 1), date(2026, 9, 9),
    )  # fmt: skip
    # 31 March compares with all of February (clamped), not "3 March".
    assert span(PeriodKey.MONTH, date(2027, 3, 31))[2:] == (date(2027, 2, 1), date(2027, 2, 28))


def test_last_month_across_a_year_boundary() -> None:
    assert span(PeriodKey.LAST_MONTH, date(2027, 1, 15)) == (
        date(2026, 12, 1), date(2026, 12, 31), date(2026, 11, 1), date(2026, 11, 30),
    )  # fmt: skip


@pytest.mark.parametrize(
    ("today", "start"),
    [
        (date(2026, 10, 9), date(2026, 4, 1)),
        (date(2027, 2, 1), date(2026, 4, 1)),
        (date(2027, 4, 1), date(2027, 4, 1)),
        (date(2027, 3, 31), date(2026, 4, 1)),
    ],
)
def test_indian_financial_year(today: date, start: date) -> None:
    assert financial_year_start(today) == start


def test_financial_year_is_charted_by_month() -> None:
    period = resolve_period(PeriodKey.YEAR, date(2027, 2, 10))
    assert (period.date_from, period.previous_from, period.previous_to) == (
        date(2026, 4, 1), date(2025, 4, 1), date(2026, 2, 10),
    )  # fmt: skip
    months = bucket_starts(period)
    assert (period.bucket, len(months), months[0], months[-1]) == (
        "month", 11, date(2026, 4, 1), date(2027, 2, 1),
    )  # fmt: skip
