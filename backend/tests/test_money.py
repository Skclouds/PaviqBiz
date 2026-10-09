from decimal import Decimal as D

import pytest

from app.utils.money import calculate_line, format_quantity, round_money


def test_round_half_up_to_paisa() -> None:
    assert round_money(D("1.005")) == D("1.01")
    assert round_money(D("1.004")) == D("1.00")
    assert round_money(D("2.675")) == D("2.68")  # float would give 2.67


def test_plain_line() -> None:
    line = calculate_line(quantity=D("3"), unit_price=D("100"), discount=D("0"), tax_rate=D("0"))
    assert (line.gross, line.taxable, line.tax, line.total) == (
        D("300.00"),
        D("300.00"),
        D("0.00"),
        D("300.00"),
    )


def test_gst_is_charged_after_discount() -> None:
    line = calculate_line(
        quantity=D("2"), unit_price=D("499.50"), discount=D("99"), tax_rate=D("18")
    )
    assert line.gross == D("999.00")
    assert line.taxable == D("900.00")
    assert line.tax == D("162.00")
    assert line.total == D("1062.00")


def test_fractional_quantity_and_tax_rounding() -> None:
    line = calculate_line(
        quantity=D("1.333"), unit_price=D("33.33"), discount=D("0"), tax_rate=D("5")
    )
    assert line.gross == D("44.43")  # 44.42889 → 44.43
    assert line.tax == D("2.22")  # 2.2215 → 2.22
    assert line.total == D("46.65")


def test_discount_cannot_exceed_line() -> None:
    with pytest.raises(ValueError, match="Discount"):
        calculate_line(quantity=D("1"), unit_price=D("10"), discount=D("10.01"), tax_rate=D("0"))


@pytest.mark.parametrize(
    ("value", "text"),
    [(D("2.000"), "2"), (D("1.500"), "1.5"), (D("0.125"), "0.125"), (D("100"), "100")],
)
def test_format_quantity(value: D, text: str) -> None:
    assert format_quantity(value) == text
