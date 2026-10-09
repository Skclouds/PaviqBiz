"""Auth cookie names and helpers.

- pb_access:  JWT access token, every path, short-lived.
- pb_refresh: refresh token, only sent to /api/v1/auth, long-lived.
- pb_session: carries no secret ("1"); lets the Next.js proxy know a session probably exists so it
              can redirect logged-out visitors before rendering. The API never trusts it.
All are HTTP-only and SameSite=Lax; Secure outside development.
"""

from datetime import datetime

from fastapi import Response

from app.core.config import get_settings
from app.services.auth_service import IssuedTokens

ACCESS_COOKIE = "pb_access"
REFRESH_COOKIE = "pb_refresh"
SESSION_HINT_COOKIE = "pb_session"
REFRESH_COOKIE_PATH = "/api/v1/auth"


def _set(response: Response, key: str, value: str, expires: datetime, path: str = "/") -> None:
    settings = get_settings()
    response.set_cookie(
        key,
        value,
        expires=expires,
        path=path,
        domain=settings.COOKIE_DOMAIN,
        secure=settings.cookie_secure,
        httponly=True,
        samesite="lax",
    )


def set_auth_cookies(response: Response, tokens: IssuedTokens) -> None:
    _set(response, ACCESS_COOKIE, tokens.access_token, tokens.access_expires_at)
    _set(
        response,
        REFRESH_COOKIE,
        tokens.refresh_token,
        tokens.refresh_expires_at,
        path=REFRESH_COOKIE_PATH,
    )
    _set(response, SESSION_HINT_COOKIE, "1", tokens.refresh_expires_at)


def clear_auth_cookies(response: Response) -> None:
    settings = get_settings()
    for key, path in (
        (ACCESS_COOKIE, "/"),
        (REFRESH_COOKIE, REFRESH_COOKIE_PATH),
        (SESSION_HINT_COOKIE, "/"),
    ):
        response.delete_cookie(
            key,
            path=path,
            domain=settings.COOKIE_DOMAIN,
            secure=settings.cookie_secure,
            httponly=True,
            samesite="lax",
        )
