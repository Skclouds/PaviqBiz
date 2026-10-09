import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.permissions import Role
from app.schemas.auth import LinkToken, NewPassword, clean_full_name


def _normalise_email(value: str) -> str:
    return value.strip().lower()


class InvitationCreate(BaseModel):
    email: EmailStr = Field(max_length=254)
    role: Role = Role.STAFF

    _normalise = field_validator("email", mode="before")(_normalise_email)


class InvitationOut(BaseModel):
    id: uuid.UUID
    email: str
    role: Role
    status: Literal["PENDING", "EXPIRED"]
    invited_by_name: str | None
    created_at: datetime
    expires_at: datetime
    last_sent_at: datetime | None
    # How the most recent email went: SENT (accepted by the provider) or FAILED.
    email_status: Literal["SENT", "FAILED"] | None


class InvitationPreview(BaseModel):
    """Shown on the accept page (before signing in)."""

    organization_name: str
    invited_by_name: str | None
    email: str
    role: Role
    account_exists: bool
    expires_at: datetime


class InvitationAccept(BaseModel):
    token: LinkToken
    # Only for someone without a PaviqBiz account: creates it with the invited email.
    full_name: str | None = Field(default=None, max_length=120)
    password: NewPassword | None = None

    @field_validator("full_name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return clean_full_name(value) if value is not None else None
