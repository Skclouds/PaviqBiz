"""Money and quantity arithmetic. Always Decimal, never float.

Rounding rule (mirrored in frontend/utils/money.ts for the live preview):
each line's amounts are rounded to the paisa (ROUND_HALF_UP), and document totals are the sums
of the rounded line amounts — so the lines on a printed bill always add up to its total.
"""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from app.core.config import get_settings

PAISA = Decimal("0.01")
ZERO = Decimal("0.00")


def round_money(value: Decimal) -> Decimal:
    return value.quantize(PAISA, rounding=ROUND_HALF_UP)


def format_quantity(value: Decimal) -> str:
    """Decimal("2.000") → "2", Decimal("1.500") → "1.5"."""
    text = format(value.normalize(), "f")
    return text


@dataclass(frozen=True)
class LineAmounts:
    gross: Decimal  # quantity × unit price
    discount: Decimal
    taxable: Decimal  # gross − discount
    tax: Decimal
    total: Decimal  # taxable + tax


def calculate_line(
    *, quantity: Decimal, unit_price: Decimal, discount: Decimal, tax_rate: Decimal
) -> LineAmounts:
    """Prices exclude GST; GST is charged on the discounted amount."""
    gross = round_money(quantity * unit_price)
    discount = round_money(discount)
    if discount > gross:
        raise ValueError("Discount can't be more than the line amount")
    taxable = gross - discount
    tax = round_money(taxable * tax_rate / 100)
    return LineAmounts(
        gross=gross, discount=discount, taxable=taxable, tax=tax, total=taxable + tax
    )


def business_today() -> date:
    return datetime.now(ZoneInfo(get_settings().BUSINESS_TIMEZONE)).date()
