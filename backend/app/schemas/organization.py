import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.permissions import Role
from app.schemas.validators import (
    blank_to_none,
    clean_gstin,
    clean_invoice_prefix,
    clean_name,
    clean_phone,
)

BUSINESS_NAME_MESSAGE = "Please enter your business name"


class OrganizationFields(BaseModel):
    business_type: str | None = Field(default=None, max_length=60)
    phone: str | None = Field(default=None, max_length=20)
    email: EmailStr | None = Field(default=None, max_length=254)
    address: str | None = Field(default=None, max_length=500)
    city: str | None = Field(default=None, max_length=80)
    state: str | None = Field(default=None, max_length=80)
    gstin: str | None = Field(default=None, max_length=15)
    # Invoice settings (Phase 12)
    invoice_prefix: str | None = Field(default=None, max_length=8)
    bank_details: str | None = Field(default=None, max_length=500)
    invoice_terms: str | None = Field(default=None, max_length=1000)

    _blank = field_validator(
        "business_type",
        "phone",
        "email",
        "address",
        "city",
        "state",
        "gstin",
        "invoice_prefix",
        "bank_details",
        "invoice_terms",
        mode="before",
    )(blank_to_none)
    _phone = field_validator("phone")(clean_phone)
    _gstin = field_validator("gstin")(clean_gstin)
    _prefix = field_validator("invoice_prefix")(clean_invoice_prefix)


class OrganizationCreate(OrganizationFields):
    name: str = Field(min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        return clean_name(value, BUSINESS_NAME_MESSAGE)


class OrganizationUpdate(OrganizationFields):
    """PATCH: only fields present in the request are changed."""

    name: str | None = Field(default=None, min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _name_not_cleared(cls, value: str | None) -> str:
        # Runs only when "name" is sent; omitting it leaves the name unchanged.
        if value is None:
            raise ValueError("Business name cannot be empty")
        return clean_name(value, BUSINESS_NAME_MESSAGE)


class OrganizationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    business_type: str | None
    phone: str | None
    email: str | None
    address: str | None
    city: str | None
    state: str | None
    gstin: str | None
    invoice_prefix: str
    bank_details: str | None
    invoice_terms: str | None
    created_at: datetime


class MemberCreate(BaseModel):
    email: EmailStr
    role: Role = Role.STAFF

    @field_validator("email", mode="before")
    @classmethod
    def _normalise(cls, value: str) -> str:
        return value.strip().lower()


class MemberUpdate(BaseModel):
    role: Role


class MemberOut(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    full_name: str
    email: str
    role: Role
    joined_at: datetime


class ActivityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    action: str
    user_id: uuid.UUID | None
    entity_type: str | None
    entity_id: uuid.UUID | None
    details: dict[str, Any] | None
    actor_name: str | None = None
    created_at: datetime
