from decimal import Decimal

import pytest

from app.documents.base import indian_grouping, money
from app.utils.amount_words import amount_in_words, number_in_words
from app.utils.gst import (
    SupplyType,
    business_state_code,
    default_place_of_supply,
    gstin_state_code,
    split_tax,
    state_code,
    state_label,
    state_tax_name,
    supply_type,
)


def test_state_codes() -> None:
    assert state_code("Maharashtra") == "27"
    assert state_code("  tamil   nadu ") == "33"
    assert state_code("Atlantis") is None
    assert state_code(None) is None
    assert state_label("29") == "29 - Karnataka"
    assert gstin_state_code("27ABCDE1234F1Z5") == "27"
    assert gstin_state_code("99ABCDE1234F1Z5") is None  # not a state


def test_gstin_beats_address_for_the_business() -> None:
    assert business_state_code(gstin="29ABCDE1234F1Z5", state="Maharashtra") == "29"
    assert business_state_code(gstin=None, state="Maharashtra") == "27"
    assert business_state_code(gstin=None, state=None) is None


@pytest.mark.parametrize(
    ("buyer_gstin", "buyer_state", "expected"),
    [
        ("29ABCDE1234F1Z5", "Maharashtra", "29"),  # registered buyer: GSTIN state
        (None, "Gujarat", "24"),  # unregistered: recorded address (IGST Act 10(1)(ca))
        (None, None, "27"),  # walk-in / no address: supplier's location
    ],
)
def test_default_place_of_supply(
    buyer_gstin: str | None, buyer_state: str | None, expected: str
) -> None:
    place = default_place_of_supply(
        seller_code="27", buyer_gstin=buyer_gstin, buyer_state=buyer_state
    )
    assert place == expected


def test_supply_type() -> None:
    assert supply_type(seller_code="27", place_of_supply="27") is SupplyType.INTRA
    assert supply_type(seller_code="27", place_of_supply="29") is SupplyType.INTER
    # Unknown seller state: treated as intra-state (and the invoice asks for the state).
    assert supply_type(seller_code=None, place_of_supply="29") is SupplyType.INTRA


@pytest.mark.parametrize(
    ("tax", "cgst", "sgst"),
    [("54.00", "27.00", "27.00"), ("0.05", "0.03", "0.02"), ("0.01", "0.01", "0.00"),
     ("0.00", "0.00", "0.00"), ("1234.57", "617.29", "617.28")],
)  # fmt: skip
def test_intra_state_split_always_adds_up(tax: str, cgst: str, sgst: str) -> None:
    split = split_tax(Decimal(tax), SupplyType.INTRA)
    assert (split.cgst, split.sgst, split.igst) == (Decimal(cgst), Decimal(sgst), Decimal("0"))
    assert split.cgst + split.sgst == Decimal(tax)


def test_inter_state_is_all_igst() -> None:
    split = split_tax(Decimal("252.00"), SupplyType.INTER)
    assert (split.cgst, split.sgst, split.igst) == (Decimal("0"), Decimal("0"), Decimal("252.00"))


def test_utgst_in_union_territories_without_legislature() -> None:
    assert [state_tax_name(c) for c in ("04", "26", "31", "35", "38")] == ["UTGST"] * 5
    assert state_tax_name("07") == "SGST"  # Delhi has a legislature
    assert state_tax_name("34") == "SGST"  # Puducherry too
    assert state_tax_name(None) == "SGST"


@pytest.mark.parametrize(
    ("n", "words"),
    [
        (0, "Zero"),
        (7, "Seven"),
        (45, "Forty-Five"),
        (100, "One Hundred"),
        (1001, "One Thousand One"),
        (125050, "One Lakh Twenty-Five Thousand Fifty"),
        (10000000, "One Crore"),
        (123456789, "Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred Eighty-Nine"),
    ],
)
def test_number_in_words_indian_system(n: int, words: str) -> None:
    assert number_in_words(n) == words


def test_amount_in_words() -> None:
    assert amount_in_words(Decimal("1180.00")) == "Rupees One Thousand One Hundred Eighty Only"
    assert amount_in_words(Decimal("2006.50")) == ("Rupees Two Thousand Six and Fifty Paise Only")
    assert amount_in_words(Decimal("0.05")) == "Rupees Zero and Five Paise Only"


def test_indian_number_grouping() -> None:
    assert indian_grouping("999") == "999"
    assert indian_grouping("1000") == "1,000"
    assert indian_grouping("125000") == "1,25,000"
    assert indian_grouping("12500000") == "1,25,00,000"
    assert money(Decimal("125000.5")) == "1,25,000.50"
    assert money(Decimal("-1500")) == "-1,500.00"
    assert money(Decimal("1180"), symbol=True) in ("₹1,180.00", "Rs.1,180.00")
