import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, computed_field, field_validator

from app.schemas.validators import blank_to_none, clean_gstin, clean_name, clean_phone

NAME_MESSAGE = "Please enter the customer's name"
_OPTIONAL = ("phone", "email", "gstin", "address", "city", "state", "notes")


class CustomerFields(BaseModel):
    phone: str | None = Field(default=None, max_length=20)
    email: EmailStr | None = Field(default=None, max_length=254)
    gstin: str | None = Field(default=None, max_length=15)
    address: str | None = Field(default=None, max_length=500)
    city: str | None = Field(default=None, max_length=80)
    state: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=2000)

    _blank = field_validator(*_OPTIONAL, mode="before")(blank_to_none)
    _phone = field_validator("phone")(clean_phone)
    _gstin = field_validator("gstin")(clean_gstin)


class CustomerCreate(CustomerFields):
    name: str = Field(min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return clean_name(value, NAME_MESSAGE)


class CustomerUpdate(CustomerFields):
    """PATCH: only fields present in the request change; "" clears an optional field."""

    name: str | None = Field(default=None, min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _name_not_cleared(cls, value: str | None) -> str:
        if value is None:
            raise ValueError(NAME_MESSAGE)
        return clean_name(value, NAME_MESSAGE)


class CustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    phone: str | None
    email: str | None
    gstin: str | None
    address: str | None
    city: str | None
    state: str | None
    notes: str | None
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None


CustomerStatus = Literal["active", "archived", "all"]
CustomerSort = Literal["-created_at", "created_at", "name", "-name"]


class CustomerListParams(BaseModel):
    """Query string for GET /customers."""

    q: str | None = Field(default=None, max_length=100, description="Name, phone or email")
    city: str | None = Field(default=None, max_length=80)
    status: CustomerStatus = "active"
    sort: CustomerSort = "-created_at"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", "city", mode="before")(blank_to_none)


class CustomerFacets(BaseModel):
    """Values for the list page's filter dropdowns."""

    cities: list[str]
    total_active: int
    total_archived: int
