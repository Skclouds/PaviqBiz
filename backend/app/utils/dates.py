"""Date helpers for user-facing text (notification titles etc.)."""

from datetime import date


def format_date_short(value: date) -> str:
    """date(2026, 10, 9) → "9 Oct 2026"."""
    return f"{value.day} {value:%b %Y}"
