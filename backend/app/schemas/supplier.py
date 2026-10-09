import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, computed_field, field_validator

from app.schemas.types import Money
from app.schemas.validators import blank_to_none, clean_gstin, clean_name, clean_phone

NAME_MESSAGE = "Please enter the supplier's name"
_OPTIONAL = ("phone", "email", "gstin", "address", "city", "state", "notes")


class SupplierFields(BaseModel):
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


class SupplierCreate(SupplierFields):
    name: str = Field(min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return clean_name(value, NAME_MESSAGE)


class SupplierUpdate(SupplierFields):
    """PATCH: only fields present in the request change; "" clears an optional field."""

    name: str | None = Field(default=None, min_length=2, max_length=120)

    @field_validator("name")
    @classmethod
    def _name_not_cleared(cls, value: str | None) -> str:
        if value is None:
            raise ValueError(NAME_MESSAGE)
        return clean_name(value, NAME_MESSAGE)


class SupplierOut(BaseModel):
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
    # What the business still owes this supplier on completed bills.
    balance_due: Money = Field(default=Decimal("0"))

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_archived(self) -> bool:
        return self.archived_at is not None


class SupplierTotals(BaseModel):
    """Completed bills from one supplier, all time."""

    bills: int
    purchased: Money
    paid: Money
    balance_due: Money
    overdue: Money


class SupplierListParams(BaseModel):
    q: str | None = Field(default=None, max_length=100, description="Name, phone, email or GSTIN")
    status: Literal["active", "archived", "all"] = "active"
    owing: bool = Field(default=False, description="Only suppliers the business owes money")
    sort: Literal["name", "-name", "-created_at", "-balance"] = "name"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)
