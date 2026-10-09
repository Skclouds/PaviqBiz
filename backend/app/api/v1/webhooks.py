"""Public endpoints called by messaging providers (no session; each request is verified)."""

import logging
from typing import Annotated

from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import PlainTextResponse, Response

from app.api.dependencies import DbSession
from app.core.exceptions import error_response
from app.services.billing_service import WebhookRejected as PaymentWebhookRejected
from app.services.billing_service import handle_payment_webhook
from app.services.messaging_service import WebhookRejected, handle_webhook, verify_subscription

logger = logging.getLogger("app.messaging")

router = APIRouter(prefix="/webhooks", tags=["webhooks"])
MAX_BODY = 1_000_000


@router.get("/whatsapp/{key}", response_class=PlainTextResponse, include_in_schema=False)
def whatsapp_verify(
    key: str,
    db: DbSession,
    mode: Annotated[str | None, Query(alias="hub.mode")] = None,
    token: Annotated[str | None, Query(alias="hub.verify_token")] = None,
    challenge: Annotated[str | None, Query(alias="hub.challenge", max_length=200)] = None,
) -> Response:
    """Meta's one-time check when the webhook is set up: echo the challenge if the verify token
    matches this business's."""
    if challenge and verify_subscription(db, key, mode, token):
        return PlainTextResponse(challenge)
    return error_response(403, "WEBHOOK_REJECTED", "Verification failed.")


@router.post("/whatsapp/{key}", include_in_schema=False)
async def whatsapp_events(
    key: str,
    request: Request,
    db: DbSession,
    signature: Annotated[str | None, Header(alias="X-Hub-Signature-256")] = None,
) -> Response:
    """Delivery status updates and replies, signed by Meta with the app secret (HMAC-SHA256)."""
    body = await request.body()
    if len(body) > MAX_BODY:
        return error_response(413, "TOO_LARGE", "Request too large.")
    try:
        applied = handle_webhook(db, key, body, signature)
    except WebhookRejected as exc:
        logger.warning("whatsapp_webhook_rejected", extra={"reason": str(exc)})
        return error_response(403, "WEBHOOK_REJECTED", "Request rejected.")
    return PlainTextResponse(f"ok {applied}")


@router.post("/razorpay", include_in_schema=False)
async def razorpay_events(
    request: Request,
    db: DbSession,
    signature: Annotated[str | None, Header(alias="X-Razorpay-Signature")] = None,
) -> Response:
    """Phase 19: PaviqBiz plan payments, signed by Razorpay with the webhook secret
    (HMAC-SHA256 of the raw body). Confirms payments even if the customer closed the browser."""
    body = await request.body()
    if len(body) > MAX_BODY:
        return error_response(413, "TOO_LARGE", "Request too large.")
    try:
        outcome = handle_payment_webhook(db, body, signature)
    except PaymentWebhookRejected as exc:
        logger.warning("razorpay_webhook_rejected", extra={"reason": str(exc)})
        return error_response(403, "WEBHOOK_REJECTED", "Request rejected.")
    return PlainTextResponse(outcome)
