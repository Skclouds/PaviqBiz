"""Shared field types for money and quantities.

Money is exchanged as a decimal *string* ("1250.00") so no client ever does float maths on it.
Inputs accept numbers or strings; at most 2 decimal places for money, 3 for quantities.
"""

from decimal import Decimal
from typing import Annotated

from pydantic import Field, PlainSerializer

from app.utils.money import format_quantity

_money_out = PlainSerializer(lambda v: f"{v:.2f}", return_type=str, when_used="json")
_quantity_out = PlainSerializer(format_quantity, return_type=str, when_used="json")

# Response fields
Money = Annotated[Decimal, _money_out]
Quantity = Annotated[Decimal, _quantity_out]

# Request fields
MoneyIn = Annotated[Decimal, Field(ge=0, le=Decimal("9999999999.99"), decimal_places=2)]
QuantityIn = Annotated[Decimal, Field(gt=0, le=Decimal("999999999.999"), decimal_places=3)]
TaxRateIn = Annotated[Decimal, Field(ge=0, le=100, decimal_places=2)]
StockQuantityIn = Annotated[Decimal, Field(ge=0, le=Decimal("999999999.999"), decimal_places=3)]


def _format_cost(value: Decimal) -> str:
    """Unit costs keep up to 4 decimal places (weighted averages), shown with at least 2:
    "41.6667", "40.50", "40.00"."""
    text = f"{value:.4f}".rstrip("0")
    whole, _, fraction = text.partition(".")
    return f"{whole}.{fraction.ljust(2, '0')}"


# Unit cost (Phase 14): stored to 4 decimal places.
Cost = Annotated[Decimal, PlainSerializer(_format_cost, return_type=str, when_used="json")]
CostIn = Annotated[Decimal, Field(ge=0, le=Decimal("99999999.9999"), decimal_places=4)]
