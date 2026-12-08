from fastapi import APIRouter, Request, Response, status

from app.api.cookies import ACCESS_COOKIE, REFRESH_COOKIE, clear_auth_cookies, set_auth_cookies
from app.api.dependencies import Client, CurrentAuth, DbSession
from app.core.exceptions import AppError, error_response
from app.core.security import decode_access_token
from app.models.email_message import EmailStatus
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    PreferencesRequest,
    ResetPasswordRequest,
    SessionOut,
    SignupRequest,
    SwitchOrganizationRequest,
    TokenRequest,
)
from app.schemas.common import ApiResponse
from app.services.account_service import AccountService
from app.services.auth_service import AuthResult, AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/signup", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[SessionOut])
def signup(
    data: SignupRequest, response: Response, db: DbSession, client: Client
) -> ApiResponse[SessionOut]:
    result = AuthService(db).signup(data, client)
    set_auth_cookies(response, result.tokens)
    return ApiResponse(data=result.session, message=send_signup_confirmation(db, result))


def send_signup_confirmation(db: DbSession, result: AuthResult) -> str:
    """Sends the "confirm your email" link after signup (web and app); returns the message."""
    email = result.session.user.email
    user = UserRepository(db).get(result.session.user.id)
    sent = user is not None and AccountService(db).send_verification(user) is EmailStatus.SENT
    return (
        f"Account created. We've sent a confirmation link to {email}."
        if sent
        else "Account created. We couldn't send the confirmation email just now; we'll keep "
        "trying for the next hour, or you can resend it later."
    )


@router.post("/login", response_model=ApiResponse[SessionOut])
def login(
    data: LoginRequest, response: Response, db: DbSession, client: Client
) -> ApiResponse[SessionOut]:
    result = AuthService(db).login(data, client)
    set_auth_cookies(response, result.tokens)
    return ApiResponse(data=result.session, message="Logged in")


@router.post("/refresh", response_model=ApiResponse[SessionOut])
def refresh(
    request: Request, response: Response, db: DbSession, client: Client
) -> ApiResponse[SessionOut] | Response:
    try:
        result = AuthService(db).refresh(request.cookies.get(REFRESH_COOKIE), client)
    except AppError as exc:
        # Return the error ourselves so the stale cookies can be cleared on the same response.
        error = error_response(exc.status_code, exc.code, exc.message)
        clear_auth_cookies(error)
        return error
    set_auth_cookies(response, result.tokens)
    return ApiResponse(data=result.session)


@router.post("/logout", response_model=ApiResponse[None])
def logout(request: Request, response: Response, db: DbSession) -> ApiResponse[None]:
    access = request.cookies.get(ACCESS_COOKIE)
    claims = decode_access_token(access) if access else None
    AuthService(db).logout(
        request.cookies.get(REFRESH_COOKIE), claims.session_id if claims else None
    )
    clear_auth_cookies(response)
    return ApiResponse(data=None, message="Logged out")


# ---- account management (Phase 13) ---------------------------------------------------------


@router.post("/verify-email", response_model=ApiResponse[None])
def verify_email(data: TokenRequest, db: DbSession) -> ApiResponse[None]:
    """Confirms the email address from the emailed link (public: works on any device)."""
    AccountService(db).verify_email(data.token)
    return ApiResponse(data=None, message="Thanks, your email is confirmed.")


@router.post("/verify-email/resend", response_model=ApiResponse[None])
def resend_verification(ctx: CurrentAuth, db: DbSession) -> ApiResponse[None]:
    result = AccountService(db).resend_verification(ctx)
    if result is None:
        return ApiResponse(data=None, message="Your email is already confirmed.")
    if result is EmailStatus.FAILED:
        raise AppError(
            "We couldn't send the email just now. We'll keep trying automatically for the next "
            "hour, or try again in a few minutes.",
            code="EMAIL_NOT_SENT",
        )
    return ApiResponse(
        data=None, message=f"We've sent a new confirmation link to {ctx.user.email}."
    )


@router.post(
    "/password/forgot", status_code=status.HTTP_202_ACCEPTED, response_model=ApiResponse[None]
)
def forgot_password(
    data: ForgotPasswordRequest, db: DbSession, client: Client
) -> ApiResponse[None]:
    """Same reply whether or not the email has an account (no account discovery)."""
    AccountService(db).request_password_reset(data.email, client)
    return ApiResponse(
        data=None,
        message=f"If there's a PaviqBiz account for {data.email}, we've sent a link to reset "
        "the password. It works for 1 hour.",
    )


@router.post("/password/reset", response_model=ApiResponse[None])
def reset_password(
    data: ResetPasswordRequest, response: Response, db: DbSession, client: Client
) -> ApiResponse[None]:
    AccountService(db).reset_password(data.token, data.password, client)
    clear_auth_cookies(response)  # every session was signed out; start fresh
    return ApiResponse(
        data=None, message="Your password has been changed. Log in with your new password."
    )


@router.post("/password/change", response_model=ApiResponse[None])
def change_password(
    data: ChangePasswordRequest, ctx: CurrentAuth, db: DbSession
) -> ApiResponse[None]:
    AccountService(db).change_password(ctx, data.current_password, data.new_password)
    return ApiResponse(
        data=None, message="Password changed. You've been signed out on your other devices."
    )


@router.get("/me", response_model=ApiResponse[SessionOut])
def me(ctx: CurrentAuth, db: DbSession) -> ApiResponse[SessionOut]:
    return ApiResponse(data=AuthService(db).session_view(ctx.user, ctx.session))


@router.patch("/me/preferences", response_model=ApiResponse[SessionOut])
def update_preferences(
    data: PreferencesRequest, ctx: CurrentAuth, db: DbSession
) -> ApiResponse[SessionOut]:
    """The signed-in person's own preferences (Phase 18: app language)."""
    ctx.user.locale = data.locale
    db.commit()
    return ApiResponse(data=AuthService(db).session_view(ctx.user, ctx.session), message="Saved")


@router.post("/switch-organization", response_model=ApiResponse[SessionOut])
def switch_organization(
    data: SwitchOrganizationRequest, ctx: CurrentAuth, db: DbSession
) -> ApiResponse[SessionOut]:
    session = AuthService(db).switch_organization(ctx, data.organization_id)
    name = session.organization.name if session.organization else "business"
    return ApiResponse(data=session, message=f"Switched to {name}")
