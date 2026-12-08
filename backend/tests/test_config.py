from typing import Any

import pytest
from pydantic import ValidationError

from app.core.config import _INSECURE_DEFAULT_SECRET, Settings
from app.schemas.common import PaginationMeta


def test_cors_origins_are_split_and_trimmed() -> None:
    settings = Settings(CORS_ORIGINS="http://a.test, http://b.test ,")
    assert settings.cors_origins == ["http://a.test", "http://b.test"]


def test_production_rejects_default_secret() -> None:
    # Pass the default explicitly: CI (and any developer shell) may export a real SECRET_KEY,
    # which Settings would otherwise pick up and this test would check the wrong thing.
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(ENVIRONMENT="production", SECRET_KEY=_INSECURE_DEFAULT_SECRET)


PROD: dict[str, Any] = {
    "ENVIRONMENT": "production",
    "SECRET_KEY": "x" * 48,
    "APP_URL": "https://app.paviqbiz.com",
    "EMAIL_BACKEND": "smtp",
    "SMTP_HOST": "email-smtp.ap-south-1.amazonaws.com",
    "EMAIL_FROM": "PaviqBiz <no-reply@paviqbiz.com>",
}


def test_production_accepts_strong_secret() -> None:
    settings = Settings(**PROD, CORS_ORIGINS="https://app.paviqbiz.com")
    assert settings.is_production
    assert settings.cookie_secure


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"CORS_ORIGINS": "http://app.paviqbiz.com"}, "https"),
        ({"CORS_ORIGINS": "https://app.paviqbiz.com", "COOKIE_SECURE": False}, "COOKIE_SECURE"),
        ({"CORS_ORIGINS": "*"}, "CORS_ORIGINS"),
    ],
)
def test_production_rejects_unsafe_settings(overrides: dict[str, Any], message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        Settings(**PROD, **overrides)


def test_staging_may_use_http_origins_but_not_insecure_cookies() -> None:
    staging = {**PROD, "ENVIRONMENT": "staging", "CORS_ORIGINS": "http://10.0.0.5:3000"}
    assert Settings(**staging).cookie_secure
    with pytest.raises(ValidationError, match="COOKIE_SECURE"):
        Settings(**staging, COOKIE_SECURE=False)


@pytest.mark.parametrize(
    ("total", "page_size", "expected_pages"),
    [(0, 20, 0), (1, 20, 1), (20, 20, 1), (125, 20, 7)],
)
def test_pagination_total_pages(total: int, page_size: int, expected_pages: int) -> None:
    meta = PaginationMeta.build(page=1, page_size=page_size, total=total)
    assert meta.total_pages == expected_pages


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"EMAIL_BACKEND": "console"}, "EMAIL_BACKEND=smtp"),
        ({"SMTP_HOST": None}, "EMAIL_BACKEND=smtp"),
        ({"EMAIL_FROM": "PaviqBiz <no-reply@localhost>"}, "real domain"),
        ({"SMTP_SECURITY": "none"}, "local mail catchers"),
        ({"APP_URL": "http://app.paviqbiz.com"}, "APP_URL"),
    ],
)
def test_production_needs_real_email_delivery(overrides: dict[str, Any], message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        Settings(**{**PROD, "CORS_ORIGINS": "https://app.paviqbiz.com", **overrides})


def test_email_backend_defaults() -> None:
    assert Settings(ENVIRONMENT="development").email_backend == "console"
    assert Settings(ENVIRONMENT="test").email_backend == "memory"
    assert Settings(APP_URL="http://localhost:3000/").app_url == "http://localhost:3000"


def test_whatsapp_provider_rules() -> None:
    from cryptography.fernet import Fernet

    prod = {**PROD, "CORS_ORIGINS": "https://app.paviqbiz.com"}
    assert Settings(ENVIRONMENT="development").whatsapp_provider == "fake"
    assert Settings(**prod).whatsapp_provider == "disabled"
    with pytest.raises(ValidationError, match="development only"):
        Settings(**prod, WHATSAPP_PROVIDER="fake")
    with pytest.raises(ValidationError, match="DATA_ENCRYPTION_KEY"):
        Settings(**prod, WHATSAPP_PROVIDER="meta")
    with pytest.raises(ValidationError, match="Fernet key"):
        Settings(DATA_ENCRYPTION_KEY="CHANGE_ME")
    key = Fernet.generate_key().decode()
    assert (
        Settings(**prod, WHATSAPP_PROVIDER="meta", DATA_ENCRYPTION_KEY=key).whatsapp_provider
        == "meta"
    )
    assert Settings(APP_URL="https://x.in").api_public_url == "https://x.in"
