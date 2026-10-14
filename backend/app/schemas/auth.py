import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

from app.core.permissions import Role
from app.core.platform import PlatformRole
from app.schemas.billing import SessionSubscriptionOut

PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 128


def _normalise_email(value: str) -> str:
    return value.strip().lower()


def check_password_strength(value: str) -> str:
    """The same rules for signup, password reset and password change."""
    if value.strip() != value or not value.strip():
        raise ValueError("Password must not start or end with spaces")
    if value.isdigit() or value.isalpha():
        raise ValueError("Use a mix of letters and numbers or symbols")
    return value


NewPassword = Annotated[
    str,
    Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH),
    AfterValidator(check_password_strength),
]


Locale = Literal["en", "hi", "mr"]


class SignupRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr = Field(max_length=254)
    password: NewPassword
    locale: Locale = "en"  # the language chosen on the signup page

    _normalise = field_validator("email", mode="before")(_normalise_email)

    @field_validator("full_name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        return clean_full_name(value)


def clean_full_name(value: str) -> str:
    value = " ".join(value.split())
    if len(value) < 2:
        raise ValueError("Please enter your full name")
    return value


class LoginRequest(BaseModel):
    email: EmailStr
    # No strength rules on login: just bounded length.
    password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)

    _normalise = field_validator("email", mode="before")(_normalise_email)


class SwitchOrganizationRequest(BaseModel):
    organization_id: uuid.UUID


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    email_verified: bool
    locale: str
    created_at: datetime


class PreferencesRequest(BaseModel):
    locale: Locale


# ---- Account management (Phase 13) -------------------------------------------------------

LinkToken = Annotated[str, Field(min_length=20, max_length=200)]


class TokenRequest(BaseModel):
    token: LinkToken


class MobileRefreshRequest(BaseModel):
    """The Android app keeps its refresh token in the device's secure storage and sends it here
    (the web uses an HTTP-only cookie instead)."""

    refresh_token: str = Field(min_length=20, max_length=200)


class MobileLogoutRequest(BaseModel):
    refresh_token: str | None = Field(default=None, max_length=200)


class MobileTokensOut(BaseModel):
    access_token: str
    access_expires_at: datetime
    refresh_token: str
    refresh_expires_at: datetime
    token_type: Literal["Bearer"] = "Bearer"  # noqa: S105 (a scheme name, not a secret)


class MobileSessionOut(BaseModel):
    session: "SessionOut"
    tokens: MobileTokensOut


class ForgotPasswordRequest(BaseModel):
    email: EmailStr

    _normalise = field_validator("email", mode="before")(_normalise_email)


class ResetPasswordRequest(BaseModel):
    token: LinkToken
    password: NewPassword


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)
    new_password: NewPassword

    @model_validator(mode="after")
    def _different(self) -> "ChangePasswordRequest":
        if self.new_password == self.current_password:
            raise ValueError("Choose a password different from your current one")
        return self


class MembershipOut(BaseModel):
    organization_id: uuid.UUID
    organization_name: str
    role: Role


class ActiveOrganizationOut(BaseModel):
    id: uuid.UUID
    name: str
    role: Role
    permissions: list[str]
    # Phase 19: the plan (for showing upgrade prompts; the API enforces limits itself), and
    # whether PaviqBiz has suspended the business (then nothing else works).
    subscription: SessionSubscriptionOut | None = None
    suspended: bool = False
    suspension_reason: str | None = None


class SessionOut(BaseModel):
    """Everything the frontend needs to render an authenticated user."""

    user: UserOut
    organization: ActiveOrganizationOut | None
    memberships: list[MembershipOut]
    # PaviqLabs staff only (Phase 19); separate from the role in a business.
    platform_role: PlatformRole | None = None
    platform_permissions: list[str] = []
