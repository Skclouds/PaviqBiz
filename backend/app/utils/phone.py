"""Phone number normalization for Indian small-business use.

Numbers are stored in one canonical form so the same customer can't be added twice as
"98765 43210" and "+91-98765-43210", and so searching by any part of the number works.
"""

import re

_SEPARATORS = re.compile(r"[\s\-().]")
_PLAUSIBLE = re.compile(r"\+?\d{7,15}")


def normalize_phone(raw: str) -> str:
    """Returns +91XXXXXXXXXX for Indian numbers, +<digits> for other international numbers,
    or plain digits for short local/landline numbers. Raises ValueError if not a phone number."""
    value = _SEPARATORS.sub("", raw.strip())
    if not _PLAUSIBLE.fullmatch(value):
        raise ValueError("Enter a valid phone number")

    digits = value.lstrip("+")
    if value.startswith("+"):
        return f"+{digits}"
    if len(digits) == 10 and digits[0] in "6789":  # Indian mobile without country code
        return f"+91{digits}"
    if len(digits) == 11 and digits.startswith("0"):  # 0-prefixed mobile or STD landline
        return f"+91{digits[1:]}"
    if len(digits) == 12 and digits.startswith("91"):  # 91 country code without "+"
        return f"+{digits}"
    return digits


def phone_search_digits(query: str) -> str | None:
    """Digits to search phone numbers with, if the query looks like (part of) a number."""
    compact = _SEPARATORS.sub("", query.strip()).lstrip("+")
    return compact if len(compact) >= 3 and compact.isdigit() else None
