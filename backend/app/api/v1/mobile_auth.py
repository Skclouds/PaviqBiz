"""Sign-in for the Android app (Mobile Phase M1). See docs/MOBILE_APP.md.

Same accounts, sessions, rate limits, refresh-token rotation and reuse detection as the web
(`AuthService`); only the transport differs. The web gets HTTP-only cookies; the app can't use
browser cookies, so it receives the same tokens in the response body, keeps the refresh token in
the device's secure storage, and sends the access token as `Authorization: Bearer`.
No cookies are set here.
"""

from fastapi import APIRouter, Request, status

from app.api.dependencies import Client, DbSession, access_token_from
from app.api.v1.auth import send_signup_confirmation
from app.core.security import decode_access_token
from app.schemas.auth import (
    LoginRequest,
    MobileLogoutRequest,
    MobileRefreshRequest,
    MobileSessionOut,
    MobileTokensOut,
    SignupRequest,
)
from app.schemas.common import ApiResponse
from app.services.auth_service import AuthResult, AuthService

router = APIRouter(prefix="/auth/mobile", tags=["auth"])


def _out(result: AuthResult) -> MobileSessionOut:
    t = result.tokens
    return MobileSessionOut(
        session=result.session,
        tokens=MobileTokensOut(
            access_token=t.access_token,
            access_expires_at=t.access_expires_at,
            refresh_token=t.refresh_token,
            refresh_expires_at=t.refresh_expires_at,
        ),
    )


@router.post(
    "/signup", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[MobileSessionOut]
)
def mobile_signup(
    data: SignupRequest, db: DbSession, client: Client
) -> ApiResponse[MobileSessionOut]:
    """Creating an account from the app: same rules and per-IP limit as the web signup."""
    result = AuthService(db).signup(data, client)
    return ApiResponse(data=_out(result), message=send_signup_confirmation(db, result))


@router.post("/login", response_model=ApiResponse[MobileSessionOut])
def mobile_login(
    data: LoginRequest, db: DbSession, client: Client
) -> ApiResponse[MobileSessionOut]:
    return ApiResponse(data=_out(AuthService(db).login(data, client)), message="Logged in")


@router.post("/refresh", response_model=ApiResponse[MobileSessionOut])
def mobile_refresh(
    data: MobileRefreshRequest, db: DbSession, client: Client
) -> ApiResponse[MobileSessionOut]:
    """Rotates the refresh token. Presenting an already-used one ends the whole session family
    (theft is assumed), exactly as on the web."""
    return ApiResponse(data=_out(AuthService(db).refresh(data.refresh_token, client)))


@router.post("/logout", response_model=ApiResponse[None])
def mobile_logout(data: MobileLogoutRequest, request: Request, db: DbSession) -> ApiResponse[None]:
    access = access_token_from(request)
    claims = decode_access_token(access) if access else None
    AuthService(db).logout(data.refresh_token, claims.session_id if claims else None)
    return ApiResponse(data=None, message="Logged out")
