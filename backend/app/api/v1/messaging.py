import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import DbSession, require_permission
from app.billing.plans import Feature
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.messaging import (
    ConnectionCheckOut,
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
from app.services.context import TenantContext
from app.services.messaging_service import MessagingService

router = APIRouter(tags=["messaging"])

CanManage = Annotated[TenantContext, Depends(require_permission(Permission.MESSAGING_MANAGE))]
CanView = Annotated[TenantContext, Depends(require_permission(Permission.MESSAGES_VIEW))]
# Sending needs a plan with customer messaging (Phase 19); history and settings stay visible.
CanSend = Annotated[
    TenantContext,
    Depends(require_permission(Permission.MESSAGES_SEND, feature=Feature.MESSAGING)),
]
CanSeeCustomers = Annotated[TenantContext, Depends(require_permission(Permission.CUSTOMERS_VIEW))]
CanEditCustomers = Annotated[
    TenantContext, Depends(require_permission(Permission.CUSTOMERS_UPDATE))
]


@router.get("/messaging/settings", response_model=ApiResponse[MessagingSettingsOut])
def messaging_settings(ctx: CanManage, db: DbSession) -> ApiResponse[MessagingSettingsOut]:
    service = MessagingService(db, ctx)
    return ApiResponse(data=service.settings_view(service.settings()))


@router.patch("/messaging/settings", response_model=ApiResponse[MessagingSettingsOut])
def update_messaging_settings(
    data: MessagingSettingsIn, ctx: CanManage, db: DbSession
) -> ApiResponse[MessagingSettingsOut]:
    service = MessagingService(db, ctx)
    row = service.update_settings(data)
    return ApiResponse(data=service.settings_view(row), message="Messaging settings saved")


@router.post("/messaging/settings/check", response_model=ApiResponse[ConnectionCheckOut])
def check_whatsapp_connection(ctx: CanManage, db: DbSession) -> ApiResponse[ConnectionCheckOut]:
    """Asks WhatsApp for the connected number's details (nothing is sent, nothing is charged)."""
    return ApiResponse(data=MessagingService(db, ctx).check_connection())


@router.get("/messaging/usage", response_model=ApiResponse[UsageOut])
def messaging_usage(ctx: CanView, db: DbSession) -> ApiResponse[UsageOut]:
    """This calendar month's messages by channel and status, with the estimated WhatsApp cost."""
    return ApiResponse(data=MessagingService(db, ctx).usage())


@router.get("/messages", response_model=PaginatedResponse[MessageOut])
def list_messages(
    params: Annotated[MessageListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[MessageOut]:
    return MessagingService(db, ctx).search(params)


@router.post("/messages/preview", response_model=ApiResponse[PreviewOut])
def preview_message(data: MessageTarget, ctx: CanSend, db: DbSession) -> ApiResponse[PreviewOut]:
    """What would be sent, and which channels can be used for this customer (and why not)."""
    return ApiResponse(data=MessagingService(db, ctx).preview(data))


@router.post(
    "/messages", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[MessageOut]
)
def send_message(data: SendIn, ctx: CanSend, db: DbSession) -> ApiResponse[MessageOut]:
    """Queues the message; the worker sends it and its status updates as WhatsApp reports."""
    service = MessagingService(db, ctx)
    message = service.send(data)
    return ApiResponse(data=service.view(message), message="Message queued for sending")


@router.post("/messages/{message_id}/retry", response_model=ApiResponse[MessageOut])
def retry_message(message_id: uuid.UUID, ctx: CanSend, db: DbSession) -> ApiResponse[MessageOut]:
    service = MessagingService(db, ctx)
    message = service.retry(message_id)
    return ApiResponse(data=service.view(message), message="Message queued again")


@router.get(
    "/customers/{customer_id}/messaging", response_model=ApiResponse[MessagingPreferencesOut]
)
def customer_messaging(
    customer_id: uuid.UUID, ctx: CanSeeCustomers, db: DbSession
) -> ApiResponse[MessagingPreferencesOut]:
    return ApiResponse(data=MessagingService(db, ctx).preferences(customer_id))


@router.patch(
    "/customers/{customer_id}/messaging", response_model=ApiResponse[MessagingPreferencesOut]
)
def update_customer_messaging(
    customer_id: uuid.UUID, data: MessagingPreferencesIn, ctx: CanEditCustomers, db: DbSession
) -> ApiResponse[MessagingPreferencesOut]:
    """Records WhatsApp consent (with how it was given) or an opt-out, and email opt-out."""
    prefs = MessagingService(db, ctx).update_preferences(customer_id, data)
    return ApiResponse(data=prefs, message="Messaging preferences saved")
