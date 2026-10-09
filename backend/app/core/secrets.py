"""Encryption at rest for secrets the app must use later (e.g. a business's WhatsApp access
token). Values are encrypted with Fernet (AES-128-CBC + HMAC-SHA256) and never returned by the
API once saved."""

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


class SecretUnavailableError(Exception):
    """A stored secret can't be decrypted (the key changed): it must be entered again."""


def _fernet() -> Fernet:
    settings = get_settings()
    if settings.DATA_ENCRYPTION_KEY:
        return Fernet(settings.DATA_ENCRYPTION_KEY.encode())
    digest = hashlib.sha256(f"paviqbiz-data-key:{settings.SECRET_KEY}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise SecretUnavailableError("Stored secret can't be read; enter it again") from exc
