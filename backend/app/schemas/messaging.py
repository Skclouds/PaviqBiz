import re
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.messaging import MessageChannel, MessageKind, MessageStatus
from app.schemas.types import Cost, Money

_TEMPLATE_NAME = re.compile(r"^[a-z0-9_]{1,80}$")
_LANGUAGE = re.compile(r"^[a-z]{2,3}(_[A-Z]{2})?$")


# ---- settings -------------------------------------------------------------------------------


class MessagingSettingsOut(BaseModel):
    provider_mode: Literal["meta", "fake", "disabled"]  # how this PaviqBiz deployment sends
    whatsapp_enabled: bool
    phone_number_id: str | None
    waba_id: str | None
    display_phone_number: str | None
    verified_name: str | None
    has_access_token: bool  # the token itself is never returned
    has_app_secret: bool
    webhook_url: str
    verify_token: str
    last_webhook_at: datetime | None
    connection_checked_at: datetime | None
    templates: dict[MessageKind, str]  # effective names (defaults filled in)
    template_language: str
    template_bodies: dict[MessageKind, str]  # wording to approve in WhatsApp Manager
    template_has_document: dict[MessageKind, bool]
    cost_per_message: Cost | None
    monthly_limit: int | None
    email_enabled: bool
    email_reply_to: str | None  # the business's email (Settings → Business)


class MessagingSettingsIn(BaseModel):
    """PATCH: only fields present change. Secrets are write-only; "" removes a stored one."""

    whatsapp_enabled: bool | None = None
    phone_number_id: str | None = Field(default=None, max_length=32)
    waba_id: str | None = Field(default=None, max_length=32)
    access_token: str | None = Field(default=None, max_length=1000)
    app_secret: str | None = Field(default=None, max_length=200)
    templates: dict[MessageKind, str] | None = None
    template_language: str | None = Field(default=None, max_length=10)
    cost_per_message: (
        Annotated[Decimal, Field(ge=0, le=Decimal("1000"), decimal_places=4)] | None
    ) = None
    monthly_limit: Annotated[int, Field(ge=0, le=1_000_000)] | None = None
    email_enabled: bool | None = None

    @field_validator("phone_number_id", "waba_id", mode="before")
    @classmethod
    def _digits(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.strip()
            if value and not value.isdigit():
                raise ValueError("Use the numeric ID shown in WhatsApp Manager")
            return value or None
        return value

    @field_validator("access_token", "app_secret", mode="before")
    @classmethod
    def _strip(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("templates")
    @classmethod
    def _template_names(cls, value: dict[MessageKind, str] | None) -> dict[MessageKind, str] | None:
        if value is None:
            return None
        cleaned: dict[MessageKind, str] = {}
        for kind, name in value.items():
            name = name.strip()
            if not _TEMPLATE_NAME.match(name):
                raise ValueError("Template names use lowercase letters, numbers and _ only")
            cleaned[kind] = name
        return cleaned

    @field_validator("template_language")
    @classmethod
    def _language(cls, value: str | None) -> str | None:
        if value is not None and not _LANGUAGE.match(value.strip()):
            raise ValueError("Use a WhatsApp language code such as en, en_US or hi")
        return value.strip() if value else value


class ConnectionCheckOut(BaseModel):
    ok: bool
    message: str
    display_phone_number: str | None = None
    verified_name: str | None = None


# ---- usage ----------------------------------------------------------------------------------


class ChannelUsage(BaseModel):
    queued: int
    sent: int  # accepted, including those delivered/read later
    delivered: int
    read: int
    failed: int


class UsageOut(BaseModel):
    month: str  # "2026-10"
    whatsapp: ChannelUsage
    whatsapp_billable: int  # as reported by WhatsApp's status updates
    whatsapp_estimated_cost: Money
    email: ChannelUsage
    monthly_limit: int | None
    whatsapp_counted: int  # WhatsApp messages counted against the monthly limit
    remaining: int | None


# ---- messages -------------------------------------------------------------------------------


class MessageCustomer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class MessageOut(BaseModel):
    id: uuid.UUID
    customer: MessageCustomer
    channel: MessageChannel
    kind: MessageKind
    status: MessageStatus
    to_address: str
    subject: str | None
    preview: str | None
    template_name: str | None
    sale_id: uuid.UUID | None
    payment_id: uuid.UUID | None
    params: dict[str, Any]
    error_code: str | None
    error_message: str | None
    attempts: int
    cost_estimate: Cost | None
    billable: bool | None
    pricing_category: str | None
    created_by_name: str | None
    created_at: datetime
    sent_at: datetime | None
    delivered_at: datetime | None
    read_at: datetime | None
    failed_at: datetime | None


class MessageListParams(BaseModel):
    customer_id: uuid.UUID | None = None
    sale_id: uuid.UUID | None = None
    channel: MessageChannel | None = None
    status: MessageStatus | None = None
    kind: MessageKind | None = None
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)


class MessageTarget(BaseModel):
    """What to send to whom. INVOICE needs sale_id, RECEIPT payment_id; STATEMENT takes an
    optional period (default: this financial year to today)."""

    customer_id: uuid.UUID
    kind: MessageKind
    sale_id: uuid.UUID | None = None
    payment_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None

    @model_validator(mode="after")
    def _needs(self) -> "MessageTarget":
        if self.kind is MessageKind.INVOICE and self.sale_id is None:
            raise ValueError("Choose the sale to send")
        if self.kind is MessageKind.RECEIPT and self.payment_id is None:
            raise ValueError("Choose the payment to send a receipt for")
        return self


class SendIn(MessageTarget):
    channel: MessageChannel


class ChannelOption(BaseModel):
    channel: MessageChannel
    available: bool
    reason: str | None  # why not, in plain words
    to: str | None
    template_name: str | None = None
    estimated_cost: Cost | None = None  # WhatsApp only, from the cost set in Settings


class PreviewOut(BaseModel):
    options: list[ChannelOption]
    subject: str
    email_text: str
    whatsapp_text: str  # the approved template with its variables filled in
    attachment: str | None  # file name of the attached PDF, if any
    monthly_limit: int | None
    whatsapp_counted: int


# ---- customer preferences -------------------------------------------------------------------


class MessagingPreferencesIn(BaseModel):
    whatsapp_consent: bool | None = None  # True = the customer agreed; False = withdrawn
    whatsapp_consent_note: str | None = Field(default=None, max_length=200)
    email_opt_out: bool | None = None

    @model_validator(mode="after")
    def _note_for_consent(self) -> "MessagingPreferencesIn":
        if self.whatsapp_consent and not (self.whatsapp_consent_note or "").strip():
            raise ValueError("Say how the customer agreed (e.g. 'Asked at the counter')")
        return self


class MessagingPreferencesOut(BaseModel):
    customer_id: uuid.UUID
    whatsapp_consent: bool
    whatsapp_consent_at: datetime | None
    whatsapp_consent_by: str | None
    whatsapp_consent_note: str | None
    whatsapp_opted_out_at: datetime | None
    email_opted_out_at: datetime | None
