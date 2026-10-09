"""Password hashing and token primitives.

- Passwords: Argon2id (argon2-cffi defaults, rehashed automatically when parameters change).
- Access tokens: short-lived HS256 JWTs carrying user id + session id. Organization and role
  are NOT in the token; they are loaded from the session/membership on every request.
- Refresh tokens: 256-bit random strings; only their SHA-256 hash is stored.
"""

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.config import get_settings

_hasher = PasswordHasher()
_ALGORITHM = "HS256"
_ACCESS_TOKEN_TYPE = "access"  # noqa: S105

# Verifying against this when a user doesn't exist keeps login timing uniform.
_DUMMY_HASH = _hasher.hash("paviqbiz-timing-equaliser")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


@dataclass(frozen=True)
class AccessTokenClaims:
    user_id: uuid.UUID
    session_id: uuid.UUID


def create_access_token(*, user_id: uuid.UUID, session_id: uuid.UUID) -> tuple[str, datetime]:
    settings = get_settings()
    now = datetime.now(UTC)
    expires_at = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user_id),
        "sid": str(session_id),
        "type": _ACCESS_TOKEN_TYPE,
        "iat": now,
        "exp": expires_at,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=_ALGORITHM), expires_at


def decode_access_token(token: str) -> AccessTokenClaims | None:
    """Returns None for any invalid, expired or malformed token."""
    try:
        payload = jwt.decode(
            token,
            get_settings().SECRET_KEY,
            algorithms=[_ALGORITHM],
            options={"require": ["sub", "sid", "exp", "type"]},
        )
        if payload["type"] != _ACCESS_TOKEN_TYPE:
            return None
        return AccessTokenClaims(
            user_id=uuid.UUID(payload["sub"]), session_id=uuid.UUID(payload["sid"])
        )
    except (jwt.PyJWTError, ValueError, KeyError):
        return None


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
