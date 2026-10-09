"""Reusable field cleaners/validators for request schemas."""

import re

from app.utils.phone import normalize_phone

# 2-digit state code, 10-char PAN, entity digit, 'Z', checksum character.
_GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")


def blank_to_none(value: object) -> object:
    """Trims strings; empty strings become None (so "" clears an optional field)."""
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def clean_name(value: str, message: str) -> str:
    """Collapses internal whitespace and requires at least 2 characters."""
    value = " ".join(value.split())
    if len(value) < 2:
        raise ValueError(message)
    return value


def clean_phone(value: str | None) -> str | None:
    return normalize_phone(value) if value is not None else None


def clean_hsn(value: str | None) -> str | None:
    if value is not None and not (value.isdigit() and len(value) in (4, 6, 8)):
        raise ValueError("HSN/SAC code is 4, 6 or 8 digits")
    return value


_PREFIX_RE = re.compile(r"^[A-Za-z0-9/-]{0,7}[A-Za-z/-]$")


def clean_invoice_prefix(value: str | None) -> str | None:
    """GST invoice numbers allow letters, digits, "-" and "/" (CGST Rule 46(b)). The prefix
    must not end in a digit, so prefix + number is never ambiguous (e.g. "A1" + 0005 vs "A" +
    10005)."""
    if value is None:
        return None
    if not _PREFIX_RE.match(value):
        raise ValueError(
            "Use up to 8 letters, numbers, - or /, ending in a letter, - or / (e.g. INV- or 26-27/)"
        )
    return value


def clean_state_code(value: str | None) -> str | None:
    from app.utils.gst import STATE_CODES

    if value is not None and value not in STATE_CODES:
        raise ValueError("Choose a state from the list")
    return value


def clean_gstin(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.upper()
    if not _GSTIN_RE.match(value):
        raise ValueError("Enter a valid 15-character GSTIN")
    return value
