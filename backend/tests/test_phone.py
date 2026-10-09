import pytest

from app.utils.phone import normalize_phone, phone_search_digits


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("98765 43210", "+919876543210"),
        ("+91-98765-43210", "+919876543210"),
        ("919876543210", "+919876543210"),
        ("09876543210", "+919876543210"),
        ("(020) 2612 3456", "+912026123456"),
        ("+44 20 7946 0958", "+442079460958"),
        ("2612345", "2612345"),
    ],
)
def test_normalize_phone(raw: str, expected: str) -> None:
    assert normalize_phone(raw) == expected


@pytest.mark.parametrize("raw", ["abc", "123", "98765x43210", "+", "1234567890123456"])
def test_normalize_phone_rejects_non_numbers(raw: str) -> None:
    with pytest.raises(ValueError, match="valid phone"):
        normalize_phone(raw)


@pytest.mark.parametrize(
    ("query", "expected"),
    [("98765", "98765"), ("+91 98765", "9198765"), ("Ravi", None), ("12", None)],
)
def test_phone_search_digits(query: str, expected: str | None) -> None:
    assert phone_search_digits(query) == expected
