"""Customer messaging (Phase 17): settings, sending (through the job queue), delivery status
from WhatsApp webhooks, consent and usage.

Rules:
- WhatsApp needs the customer's recorded opt-in; a "STOP" reply or a recorded opt-out stops it.
  Email goes out unless the customer opted out.
- Messages are sent by the worker, never in the request: a provider outage is retried with
  backoff (up to MAX_ATTEMPTS), permanent refusals fail at once with the reason.
- Costs are estimates from the business's own rate (₹ per message, from Meta's rate card);
  WhatsApp's status updates say whether each message was actually billable.
"""

import hashlib
import hmac
import json
import logging
import secrets
import uuid
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import (
    ConflictError,
    FieldValidationError,
    NotFoundError,
)
from app.core.secrets import SecretUnavailableError, decrypt, encrypt
from app.jobs.queue import RetryLater, enqueue
from app.mail.backends import EmailDeliveryError, OutgoingEmail, get_backend
from app.messaging.content import (
    DEFAULT_TEMPLATES,
    TEMPLATE_BODIES,
    TEMPLATE_HAS_DOCUMENT,
    ContentUnavailableError,
    build_content,
)
from app.messaging.whatsapp import (
    TemplateMessage,
    WhatsAppAccount,
    WhatsAppError,
    clean_param,
    get_provider,
)
from app.models.base import utc_now
from app.models.collection import CollectionFollowUp, FollowUpKind
from app.models.customer import Customer
from app.models.messaging import (
    STATUS_RANK,
    CustomerMessage,
    MessageChannel,
    MessageKind,
    MessageStatus,
    MessagingSettings,
)
from app.models.organization import Organization
from app.models.payment import Payment
from app.models.sale import Sale, SaleStatus
from app.models.user import User
from app.repositories.collection_repository import CollectionRepository
from app.repositories.customer_repository import CustomerRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.messaging import (
    ChannelOption,
    ChannelUsage,
    ConnectionCheckOut,
    MessageCustomer,
    MessageListParams,
    MessageOut,
    MessageTarget,
    MessagingPreferencesIn,
    MessagingPreferencesOut,
    MessagingSettingsIn,
    MessagingSettingsOut,
    PreviewOut,
    SendIn,
    UsageOut,
)
from app.services.activity_service import record_activity
from app.services.collection_service import open_invoices_for
from app.services.context import TenantContext
from app.utils.money import business_today
from app.utils.reminders import whatsapp_number

logger = logging.getLogger("app.messaging")

JOB_KIND = "message.send"
MAX_ATTEMPTS = 5
MAX_STATEMENT_DAYS = 3 * 366
STOP_WORDS = frozenset({"STOP", "UNSUBSCRIBE", "STOP ALL", "OPT OUT"})
START_WORDS = frozenset({"START", "SUBSCRIBE", "UNSTOP"})
WEBHOOK_STATUS = {
    "sent": MessageStatus.SENT,
    "delivered": MessageStatus.DELIVERED,
    "read": MessageStatus.READ,
    "failed": MessageStatus.FAILED,
}


def _new_settings(organization_id: uuid.UUID) -> MessagingSettings:
    return MessagingSettings(
        organization_id=organization_id,
        whatsapp_enabled=False,
        webhook_key=secrets.token_urlsafe(24),
        verify_token=secrets.token_urlsafe(24),
        templates={},
        template_language="en",
        email_enabled=True,
    )


def get_or_create_settings(db: Session, organization_id: uuid.UUID) -> MessagingSettings:
    row = db.scalar(
        select(MessagingSettings).where(MessagingSettings.organization_id == organization_id)
    )
    if row is None:
        row = _new_settings(organization_id)
        db.add(row)
        db.flush()
    return row


def template_name(settings: MessagingSettings, kind: MessageKind) -> str:
    return (settings.templates or {}).get(kind.value) or DEFAULT_TEMPLATES[kind]


def whatsapp_ready(settings: MessagingSettings) -> str | None:
    """Why WhatsApp can't be used by this business right now, or None if it can."""
    if get_provider() is None:
        return "WhatsApp isn't available on this PaviqBiz installation."
    if not settings.whatsapp_enabled:
        return "WhatsApp isn't turned on in Settings → Messaging."
    if not settings.phone_number_id or not settings.access_token_enc:
        return "WhatsApp isn't connected yet (Settings → Messaging)."
    return None


def month_bounds(today: date) -> tuple[datetime, datetime]:
    """Start and end (UTC) of the calendar month containing `today`, in business time."""
    zone = ZoneInfo(get_settings().BUSINESS_TIMEZONE)
    start = today.replace(day=1)
    end = (start + timedelta(days=32)).replace(day=1)
    return (
        datetime.combine(start, time.min, tzinfo=zone).astimezone(UTC),
        datetime.combine(end, time.min, tzinfo=zone).astimezone(UTC),
    )


def whatsapp_counted(db: Session, organization_id: uuid.UUID) -> int:
    """WhatsApp messages this month that count against the limit (all but failed ones)."""
    start, end = month_bounds(business_today())
    return int(
        db.scalar(
            select(func.count()).where(
                CustomerMessage.organization_id == organization_id,
                CustomerMessage.channel == MessageChannel.WHATSAPP,
                CustomerMessage.status != MessageStatus.FAILED,
                CustomerMessage.created_at >= start,
                CustomerMessage.created_at < end,
            )
        )
        or 0
    )


class MessagingService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.org = ctx.organization
        self.customers = CustomerRepository(db, ctx.organization.id)

    # ---- settings -----------------------------------------------------------------------

    def settings(self) -> MessagingSettings:
        row = get_or_create_settings(self.db, self.org.id)
        self.db.commit()
        return row

    def settings_view(self, row: MessagingSettings) -> MessagingSettingsOut:
        return MessagingSettingsOut(
            provider_mode=get_settings().whatsapp_provider,
            whatsapp_enabled=row.whatsapp_enabled,
            phone_number_id=row.phone_number_id,
            waba_id=row.waba_id,
            display_phone_number=row.display_phone_number,
            verified_name=row.verified_name,
            has_access_token=bool(row.access_token_enc),
            has_app_secret=bool(row.app_secret_enc),
            webhook_url=f"{get_settings().api_public_url}/api/v1/webhooks/whatsapp/{row.webhook_key}",
            verify_token=row.verify_token,
            last_webhook_at=row.last_webhook_at,
            connection_checked_at=row.connection_checked_at,
            templates={kind: template_name(row, kind) for kind in MessageKind},
            template_language=row.template_language,
            template_bodies=TEMPLATE_BODIES,
            template_has_document=TEMPLATE_HAS_DOCUMENT,
            cost_per_message=row.cost_per_message,
            monthly_limit=row.monthly_limit,
            email_enabled=row.email_enabled,
            email_reply_to=self.org.email,
        )

    def update_settings(self, data: MessagingSettingsIn) -> MessagingSettings:
        row = get_or_create_settings(self.db, self.org.id)
        changes = data.model_dump(exclude_unset=True)
        changed: list[str] = []
        for key in ("phone_number_id", "waba_id", "template_language", "cost_per_message",
                    "monthly_limit", "email_enabled"):  # fmt: skip
            if key in changes and getattr(row, key) != changes[key]:
                setattr(row, key, changes[key])
                changed.append(key)
        if "templates" in changes and changes["templates"] is not None:
            row.templates = {k.value if hasattr(k, "value") else k: v
                             for k, v in changes["templates"].items()}  # fmt: skip
            changed.append("templates")
        for key, column in (("access_token", "access_token_enc"), ("app_secret", "app_secret_enc")):
            if key in changes:
                value = changes[key]
                setattr(row, column, encrypt(value) if value else None)
                changed.append(key)  # the name only, never the value
        if "phone_number_id" in changed or "access_token" in changed:
            row.display_phone_number = row.verified_name = row.connection_checked_at = None
        if "whatsapp_enabled" in changes and changes["whatsapp_enabled"] is not None:
            if changes["whatsapp_enabled"] and (
                not row.phone_number_id or not row.access_token_enc
            ):
                raise FieldValidationError(
                    [("whatsapp_enabled", "Enter the phone number ID and access token first")]
                )
            if row.whatsapp_enabled != changes["whatsapp_enabled"]:
                row.whatsapp_enabled = changes["whatsapp_enabled"]
                changed.append("whatsapp_enabled")
        if changed:
            row.updated_by_id = self.ctx.user.id
            self._record("messaging.settings_updated", self.org.id, "organization",
                         {"fields": sorted(set(changed))})  # fmt: skip
        self.db.commit()
        return row

    def check_connection(self) -> ConnectionCheckOut:
        row = get_or_create_settings(self.db, self.org.id)
        provider = get_provider()
        if provider is None:
            return ConnectionCheckOut(ok=False, message="WhatsApp isn't available here.")
        if not row.phone_number_id or not row.access_token_enc:
            return ConnectionCheckOut(ok=False, message="Enter the phone number ID and token.")
        try:
            account = WhatsAppAccount(row.phone_number_id, decrypt(row.access_token_enc))
            info = provider.check(account)
        except SecretUnavailableError as exc:
            return ConnectionCheckOut(ok=False, message=str(exc))
        except WhatsAppError as exc:
            return ConnectionCheckOut(ok=False, message=str(exc))
        row.display_phone_number = (info.display_phone_number or "")[:32] or None
        row.verified_name = (info.verified_name or "")[:120] or None
        row.connection_checked_at = utc_now()
        self.db.commit()
        return ConnectionCheckOut(
            ok=True,
            message="Connected to WhatsApp.",
            display_phone_number=row.display_phone_number,
            verified_name=row.verified_name,
        )

    # ---- usage and log ------------------------------------------------------------------

    def usage(self) -> UsageOut:
        row = get_or_create_settings(self.db, self.org.id)
        self.db.commit()
        today = business_today()
        start, end = month_bounds(today)
        rows = self.db.execute(
            select(
                CustomerMessage.channel,
                CustomerMessage.status,
                func.count(),
                func.count().filter(CustomerMessage.billable.is_(True)),
                func.coalesce(
                    func.sum(CustomerMessage.cost_estimate).filter(
                        CustomerMessage.status != MessageStatus.FAILED
                    ),
                    0,
                ),
            )
            .where(
                CustomerMessage.organization_id == self.org.id,
                CustomerMessage.created_at >= start,
                CustomerMessage.created_at < end,
            )
            .group_by(CustomerMessage.channel, CustomerMessage.status)
        ).all()
        counts: dict[MessageChannel, dict[MessageStatus, int]] = {c: {} for c in MessageChannel}
        billable, cost = 0, Decimal("0")
        for channel, status, count, billed, estimate in rows:
            counts[channel][status] = int(count)
            if channel == MessageChannel.WHATSAPP:
                billable += int(billed)
                cost += Decimal(estimate or 0)

        def usage_of(c: MessageChannel) -> ChannelUsage:
            n = counts[c]
            delivered = n.get(MessageStatus.DELIVERED, 0) + n.get(MessageStatus.READ, 0)
            return ChannelUsage(
                queued=n.get(MessageStatus.QUEUED, 0),
                sent=n.get(MessageStatus.SENT, 0) + delivered,
                delivered=delivered,
                read=n.get(MessageStatus.READ, 0),
                failed=n.get(MessageStatus.FAILED, 0),
            )

        counted = whatsapp_counted(self.db, self.org.id)
        return UsageOut(
            month=f"{today:%Y-%m}",
            whatsapp=usage_of(MessageChannel.WHATSAPP),
            whatsapp_billable=billable,
            whatsapp_estimated_cost=cost.quantize(Decimal("0.01")),
            email=usage_of(MessageChannel.EMAIL),
            monthly_limit=row.monthly_limit,
            whatsapp_counted=counted,
            remaining=max(row.monthly_limit - counted, 0)
            if row.monthly_limit is not None
            else None,
        )

    def search(self, params: MessageListParams) -> PaginatedResponse[MessageOut]:
        stmt = select(CustomerMessage).where(CustomerMessage.organization_id == self.org.id)
        for column, value in (
            (CustomerMessage.customer_id, params.customer_id),
            (CustomerMessage.sale_id, params.sale_id),
            (CustomerMessage.channel, params.channel),
            (CustomerMessage.status, params.status),
            (CustomerMessage.kind, params.kind),
        ):
            if value is not None:
                stmt = stmt.where(column == value)
        total = self.db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        items = self.db.scalars(
            stmt.order_by(CustomerMessage.created_at.desc(), CustomerMessage.id)
            .offset((params.page - 1) * params.page_size)
            .limit(params.page_size)
        ).all()
        names = self._user_names({m.created_by_id for m in items if m.created_by_id})
        return PaginatedResponse(
            data=[self.view(m, names) for m in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def view(
        self, message: CustomerMessage, names: dict[uuid.UUID, str] | None = None
    ) -> MessageOut:
        if names is None:
            names = self._user_names({message.created_by_id} if message.created_by_id else set())
        return MessageOut(
            id=message.id,
            customer=MessageCustomer.model_validate(message.customer),
            channel=message.channel,
            kind=message.kind,
            status=message.status,
            to_address=message.to_address,
            subject=message.subject,
            preview=message.preview,
            template_name=message.template_name,
            sale_id=message.sale_id,
            payment_id=message.payment_id,
            params=message.params or {},
            error_code=message.error_code,
            error_message=message.error_message,
            attempts=message.attempts,
            cost_estimate=message.cost_estimate,
            billable=message.billable,
            pricing_category=message.pricing_category,
            created_by_name=names.get(message.created_by_id) if message.created_by_id else None,
            created_at=message.created_at,
            sent_at=message.sent_at,
            delivered_at=message.delivered_at,
            read_at=message.read_at,
            failed_at=message.failed_at,
        )

    # ---- preview and send ---------------------------------------------------------------

    def preview(self, target: MessageTarget) -> PreviewOut:
        customer = self._customer(target.customer_id)
        params = self._validate_target(customer, target)
        row = get_or_create_settings(self.db, self.org.id)
        draft = CustomerMessage(
            organization_id=self.org.id,
            customer_id=customer.id,
            channel=MessageChannel.EMAIL,
            kind=target.kind,
            to_address="",
            sale_id=target.sale_id,
            payment_id=target.payment_id,
            params=params,
        )
        draft.customer = customer
        try:
            content = build_content(self.db, draft, self.org)
        except ContentUnavailableError as exc:
            raise ConflictError(str(exc), code="NOTHING_TO_SEND") from exc
        finally:
            if draft in self.db:
                self.db.expunge(draft)
        body = TEMPLATE_BODIES[target.kind]
        for index, value in enumerate(content.params, start=1):
            body = body.replace(f"{{{{{index}}}}}", clean_param(value))
        self.db.commit()  # settings row may have been created
        return PreviewOut(
            options=[self._option(row, customer, c) for c in MessageChannel],
            subject=content.subject,
            email_text=content.text,
            whatsapp_text=body,
            attachment=content.document.filename if content.document else None,
            monthly_limit=row.monthly_limit,
            whatsapp_counted=whatsapp_counted(self.db, self.org.id),
        )

    def send(self, data: SendIn) -> CustomerMessage:
        customer = self._customer(data.customer_id)
        params = self._validate_target(customer, data)
        row = get_or_create_settings(self.db, self.org.id)
        option = self._option(row, customer, data.channel)
        if not option.available or option.to is None:
            raise ConflictError(option.reason or "Can't send this message.", code="CANNOT_SEND")
        message = CustomerMessage(
            organization_id=self.org.id,
            customer_id=customer.id,
            channel=data.channel,
            kind=data.kind,
            status=MessageStatus.QUEUED,
            to_address=option.to,
            sale_id=data.sale_id,
            payment_id=data.payment_id,
            params=params,
            template_name=template_name(row, data.kind)
            if data.channel is MessageChannel.WHATSAPP
            else None,
            cost_estimate=option.estimated_cost
            if data.channel is MessageChannel.WHATSAPP
            else None,
            created_by_id=self.ctx.user.id,
        )
        message.customer = customer
        self.db.add(message)
        self.db.flush()
        enqueue(self.db, JOB_KIND, {"message_id": str(message.id)}, max_attempts=MAX_ATTEMPTS + 1)
        self._record(
            "message.queued",
            customer.id,
            "customer",
            {"kind": data.kind.value, "channel": data.channel.value},
        )
        self.db.commit()
        return message

    def retry(self, message_id: uuid.UUID) -> CustomerMessage:
        message = self._message(message_id)
        if message.status != MessageStatus.FAILED:
            raise ConflictError("Only failed messages can be retried.", code="NOT_FAILED")
        row = get_or_create_settings(self.db, self.org.id)
        option = self._option(row, message.customer, message.channel)
        if not option.available or option.to is None:
            raise ConflictError(option.reason or "Can't send this message.", code="CANNOT_SEND")
        message.status = MessageStatus.QUEUED
        message.to_address = option.to
        message.attempts = 0
        message.error_code = message.error_message = None
        message.failed_at = None
        message.cost_estimate = (
            option.estimated_cost if message.channel is MessageChannel.WHATSAPP else None
        )
        enqueue(self.db, JOB_KIND, {"message_id": str(message.id)}, max_attempts=MAX_ATTEMPTS + 1)
        self.db.commit()
        return message

    def _option(
        self, row: MessagingSettings, customer: Customer, channel: MessageChannel
    ) -> ChannelOption:
        if channel is MessageChannel.EMAIL:
            reason = (
                "Email to customers is turned off in Settings → Messaging."
                if not row.email_enabled
                else "No email address saved for this customer."
                if not customer.email
                else "The customer asked not to receive emails."
                if customer.email_opted_out_at
                else None
            )
            return ChannelOption(
                channel=channel, available=reason is None, reason=reason, to=customer.email
            )
        number = whatsapp_number(customer.phone)
        reason = whatsapp_ready(row)
        if reason is None:
            if number is None:
                reason = "No mobile number (with country code) saved for this customer."
            elif customer.whatsapp_opted_out_at:
                reason = "The customer opted out of WhatsApp messages."
            elif customer.whatsapp_consent_at is None:
                reason = "Record the customer's agreement to WhatsApp messages first."
            elif (
                row.monthly_limit is not None
                and whatsapp_counted(self.db, self.org.id) >= row.monthly_limit
            ):
                reason = f"This month's limit of {row.monthly_limit} WhatsApp messages is reached."
        return ChannelOption(
            channel=channel,
            available=reason is None,
            reason=reason,
            to=f"+{number}" if number else None,
            estimated_cost=row.cost_per_message,
        )

    def _validate_target(self, customer: Customer, target: MessageTarget) -> dict[str, Any]:
        if target.kind is MessageKind.INVOICE:
            sale = self.db.get(Sale, target.sale_id)
            if (
                sale is None
                or sale.organization_id != self.org.id
                or sale.customer_id != customer.id
            ):
                raise FieldValidationError([("sale_id", "Sale not found for this customer")])
            if sale.status == SaleStatus.CANCELLED:
                raise ConflictError("A cancelled sale can't be sent.", code="SALE_CANCELLED")
        elif target.kind is MessageKind.RECEIPT:
            payment = self.db.get(Payment, target.payment_id)
            if (
                payment is None
                or payment.organization_id != self.org.id
                or payment.customer_id != customer.id
            ):
                raise FieldValidationError([("payment_id", "Payment not found for this customer")])
            if payment.voided_at:
                raise ConflictError("A voided payment has no receipt.", code="PAYMENT_VOIDED")
        elif target.kind is MessageKind.STATEMENT:
            date_to = target.date_to or business_today()
            date_from = target.date_from
            if date_from and date_from > date_to:
                raise FieldValidationError([("date_to", "Must be on or after the start date")])
            if date_from and (date_to - date_from).days + 1 > MAX_STATEMENT_DAYS:
                raise FieldValidationError([("date_from", "Pick a range of up to 3 years")])
            return {
                "date_from": date_from.isoformat() if date_from else None,
                "date_to": date_to.isoformat(),
            }
        else:
            repo = CollectionRepository(self.db, self.org.id)
            if not open_invoices_for(repo, customer.id, business_today()):
                raise ConflictError(
                    f"{customer.name} doesn't owe anything right now.", code="NOTHING_OWED"
                )
        return {}

    # ---- customer preferences -----------------------------------------------------------

    def preferences(self, customer_id: uuid.UUID) -> MessagingPreferencesOut:
        return self._preferences_view(self._customer(customer_id))

    def update_preferences(
        self, customer_id: uuid.UUID, data: MessagingPreferencesIn
    ) -> MessagingPreferencesOut:
        customer = self._customer(customer_id)
        now = utc_now()
        if data.whatsapp_consent is True:
            customer.whatsapp_consent_at = now
            customer.whatsapp_consent_by_id = self.ctx.user.id
            customer.whatsapp_consent_note = (data.whatsapp_consent_note or "").strip()[:200]
            customer.whatsapp_opted_out_at = None
            self._record("customer.whatsapp_consent", customer.id, "customer", {"granted": True})
        elif data.whatsapp_consent is False and customer.can_whatsapp:
            customer.whatsapp_opted_out_at = now
            self._record("customer.whatsapp_consent", customer.id, "customer", {"granted": False})
        if data.email_opt_out is not None:
            if data.email_opt_out and customer.email_opted_out_at is None:
                customer.email_opted_out_at = now
            elif not data.email_opt_out:
                customer.email_opted_out_at = None
            self._record("customer.email_preference", customer.id, "customer",
                         {"opted_out": data.email_opt_out})  # fmt: skip
        self.db.commit()
        return self._preferences_view(customer)

    def _preferences_view(self, customer: Customer) -> MessagingPreferencesOut:
        by = None
        if customer.whatsapp_consent_by_id:
            by = self._user_names({customer.whatsapp_consent_by_id}).get(
                customer.whatsapp_consent_by_id
            )
        return MessagingPreferencesOut(
            customer_id=customer.id,
            whatsapp_consent=customer.can_whatsapp,
            whatsapp_consent_at=customer.whatsapp_consent_at,
            whatsapp_consent_by=by,
            whatsapp_consent_note=customer.whatsapp_consent_note,
            whatsapp_opted_out_at=customer.whatsapp_opted_out_at,
            email_opted_out_at=customer.email_opted_out_at,
        )

    # ---- helpers ------------------------------------------------------------------------

    def _customer(self, customer_id: uuid.UUID) -> Customer:
        customer = self.customers.get(customer_id)
        if customer is None:
            raise NotFoundError("Customer not found", code="CUSTOMER_NOT_FOUND")
        return customer

    def _message(self, message_id: uuid.UUID) -> CustomerMessage:
        message = self.db.scalar(
            select(CustomerMessage).where(
                CustomerMessage.organization_id == self.org.id, CustomerMessage.id == message_id
            )
        )
        if message is None:
            raise NotFoundError("Message not found", code="MESSAGE_NOT_FOUND")
        return message

    def _user_names(self, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
        if not ids:
            return {}
        return dict(self.db.execute(select(User.id, User.full_name).where(User.id.in_(ids))).all())

    def _record(
        self, action: str, entity_id: uuid.UUID, entity_type: str, details: dict[str, object]
    ) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.org.id,
            user_id=self.ctx.user.id,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )


# ---- worker: send one message --------------------------------------------------------------


def _fail(db: Session, message: CustomerMessage, code: str, error: str) -> None:
    message.status = MessageStatus.FAILED
    message.failed_at = utc_now()
    message.error_code = code[:40]
    message.error_message = error[:300]
    message.cost_estimate = None
    db.commit()
    logger.warning(
        "message_failed",
        extra={"message_id": str(message.id), "code": code, "channel": message.channel},
    )


def send_message_job(db: Session, payload: dict[str, Any]) -> None:
    """Job "message.send". Re-checks consent and the record before sending; temporary provider
    failures raise RetryLater (the queue backs off), up to MAX_ATTEMPTS sends."""
    message = db.scalar(
        select(CustomerMessage)
        .where(CustomerMessage.id == uuid.UUID(str(payload["message_id"])))
        .with_for_update(of=CustomerMessage)
    )
    if message is None or message.status != MessageStatus.QUEUED:
        return  # already sent / failed / removed
    business = db.get(Organization, message.organization_id)
    if business is None:  # pragma: no cover (cascade deletes the message)
        return
    settings = get_or_create_settings(db, business.id)
    customer = message.customer
    if message.channel is MessageChannel.WHATSAPP and not customer.can_whatsapp:
        _fail(db, message, "no_consent", "The customer's WhatsApp agreement was withdrawn.")
        return
    if message.channel is MessageChannel.EMAIL and (
        customer.email_opted_out_at or not settings.email_enabled
    ):
        _fail(db, message, "opted_out", "Email to this customer is turned off.")
        return
    try:
        content = build_content(db, message, business)
    except ContentUnavailableError as exc:
        _fail(db, message, "stale", str(exc))
        return
    message.subject = content.subject[:200]
    message.preview = content.text[:4000]
    message.attempts += 1
    try:
        if message.channel is MessageChannel.WHATSAPP:
            provider = get_provider()
            reason = whatsapp_ready(settings)
            if provider is None or reason or not settings.access_token_enc:
                _fail(db, message, "not_connected", reason or "WhatsApp isn't connected.")
                return
            try:
                account = WhatsAppAccount(
                    str(settings.phone_number_id), decrypt(settings.access_token_enc)
                )
            except SecretUnavailableError as exc:
                _fail(db, message, "token", str(exc))
                return
            name = template_name(settings, message.kind)
            message.template_name = name
            message.provider_message_id = provider.send_template(
                account,
                TemplateMessage(
                    to=message.to_address.lstrip("+"),
                    template=name,
                    language=settings.template_language,
                    body_params=content.params,
                    document=content.document if TEMPLATE_HAS_DOCUMENT[message.kind] else None,
                ),
            )[:200]
            message.preview = f"[WhatsApp template {name}] " + " | ".join(
                clean_param(p) for p in content.params
            )
        else:
            message.provider_message_id = get_backend().send(
                OutgoingEmail(
                    to=message.to_address,
                    subject=content.subject,
                    text=content.text,
                    html=content.html,
                    template=f"customer_{message.kind.lower()}",
                    reply_to=business.email,
                    from_name=business.name,
                    attachments=content.attachments,
                )
            )[:200]
    except (WhatsAppError, EmailDeliveryError) as exc:
        transient = exc.transient if isinstance(exc, WhatsAppError) else not exc.permanent
        code = (exc.code if isinstance(exc, WhatsAppError) else None) or "provider"
        if transient and message.attempts < MAX_ATTEMPTS:
            message.error_code = code[:40]
            message.error_message = f"Will retry: {exc}"[:300]
            db.commit()
            raise RetryLater(str(exc)) from exc
        error = f"Gave up after {message.attempts} tries: {exc}" if transient else str(exc)
        _fail(db, message, code, error)
        return

    message.status = MessageStatus.SENT
    message.sent_at = utc_now()
    message.error_code = message.error_message = None
    if message.kind is MessageKind.REMINDER:
        db.add(
            CollectionFollowUp(
                organization_id=business.id,
                customer_id=customer.id,
                kind=FollowUpKind.WHATSAPP
                if message.channel is MessageChannel.WHATSAPP
                else FollowUpKind.EMAIL,
                note="Payment reminder sent "
                + ("on WhatsApp" if message.channel is MessageChannel.WHATSAPP else "by email")
                + " from PaviqBiz",
                created_by_id=message.created_by_id,
            )
        )
    db.commit()
    logger.info("message_sent", extra={"message_id": str(message.id), "channel": message.channel})


# ---- WhatsApp webhooks ---------------------------------------------------------------------


class WebhookRejected(Exception):
    """Not from Meta (bad signature) or not set up: answer 403 without details."""


def settings_for_webhook(db: Session, key: str) -> MessagingSettings | None:
    return db.scalar(select(MessagingSettings).where(MessagingSettings.webhook_key == key))


def verify_subscription(db: Session, key: str, mode: str | None, token: str | None) -> bool:
    row = settings_for_webhook(db, key)
    return bool(
        row
        and mode == "subscribe"
        and token
        and hmac.compare_digest(token.encode(), row.verify_token.encode())
    )


def handle_webhook(db: Session, key: str, body: bytes, signature: str | None) -> int:
    """Applies status updates and STOP/START replies. Returns how many updates were applied."""
    row = settings_for_webhook(db, key)
    if row is None or not row.app_secret_enc:
        raise WebhookRejected("not set up")
    try:
        secret = decrypt(row.app_secret_enc)
    except SecretUnavailableError as exc:
        raise WebhookRejected("secret unavailable") from exc
    expected = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    if not signature or not hmac.compare_digest(expected.encode(), signature.encode()):
        raise WebhookRejected("bad signature")
    try:
        data = json.loads(body)
    except ValueError as exc:
        raise WebhookRejected("not json") from exc

    applied = 0
    for entry in data.get("entry", []) if isinstance(data, dict) else []:
        for change in entry.get("changes", []):
            value = change.get("value") or {}
            phone_id = (value.get("metadata") or {}).get("phone_number_id")
            if row.phone_number_id and phone_id and str(phone_id) != row.phone_number_id:
                continue
            for status in value.get("statuses", []):
                applied += _apply_status(db, row, status)
            for inbound in value.get("messages", []):
                applied += _apply_inbound(db, row, inbound)
    row.last_webhook_at = utc_now()
    db.commit()
    return applied


def _timestamp(value: Any) -> datetime:
    try:
        return datetime.fromtimestamp(int(value), tz=UTC)
    except (TypeError, ValueError):
        return utc_now()


def _apply_status(db: Session, row: MessagingSettings, status: dict[str, Any]) -> int:
    new = WEBHOOK_STATUS.get(str(status.get("status")))
    wamid = status.get("id")
    if new is None or not wamid:
        return 0
    message = db.scalar(
        select(CustomerMessage).where(
            CustomerMessage.organization_id == row.organization_id,
            CustomerMessage.provider_message_id == str(wamid),
        )
    )
    if message is None:
        return 0
    at = _timestamp(status.get("timestamp"))
    pricing = status.get("pricing") or {}
    if "billable" in pricing:
        message.billable = bool(pricing["billable"])
        message.cost_estimate = row.cost_per_message if message.billable else Decimal("0")
    if pricing.get("category"):
        message.pricing_category = str(pricing["category"])[:30]
    if new is MessageStatus.FAILED:
        error = (status.get("errors") or [{}])[0]
        details = (error.get("error_data") or {}).get("details") or error.get("title") or ""
        message.status = MessageStatus.FAILED
        message.failed_at = at
        message.error_code = str(error.get("code") or "failed")[:40]
        message.error_message = (str(details) or "WhatsApp couldn't deliver the message")[:300]
        message.cost_estimate = None if not message.billable else message.cost_estimate
        return 1
    column = {
        MessageStatus.SENT: "sent_at",
        MessageStatus.DELIVERED: "delivered_at",
        MessageStatus.READ: "read_at",
    }[new]
    if getattr(message, column) is None:
        setattr(message, column, at)
    if new is MessageStatus.READ and message.delivered_at is None:
        message.delivered_at = at
    if message.status != MessageStatus.FAILED and STATUS_RANK[new] > STATUS_RANK.get(
        message.status, 0
    ):
        message.status = new
    return 1


def _apply_inbound(db: Session, row: MessagingSettings, inbound: dict[str, Any]) -> int:
    text = ((inbound.get("text") or {}).get("body") or "").strip().upper()
    if inbound.get("type") == "button":
        text = ((inbound.get("button") or {}).get("text") or "").strip().upper()
    sender = str(inbound.get("from") or "")
    if not sender or text not in STOP_WORDS | START_WORDS:
        return 0
    customers = db.scalars(
        select(Customer).where(
            Customer.organization_id == row.organization_id, Customer.phone == f"+{sender}"
        )
    ).all()
    now = utc_now()
    for customer in customers:
        if text in STOP_WORDS:
            customer.whatsapp_opted_out_at = now
        else:
            customer.whatsapp_consent_at = now
            customer.whatsapp_consent_by_id = None
            customer.whatsapp_consent_note = f"Replied {text} on WhatsApp"
            customer.whatsapp_opted_out_at = None
        record_activity(
            db,
            "customer.whatsapp_consent",
            organization_id=row.organization_id,
            user_id=None,
            entity_type="customer",
            entity_id=customer.id,
            details={"granted": text in START_WORDS, "via": "whatsapp_reply"},
            ip_address=None,
        )
    return len(customers)
