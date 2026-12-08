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


async def _read_limited(request: Request) -> bytes | None:
    """The raw body, or None if it's over MAX_BODY. Stops reading as soon as the limit is passed
    (a declared Content-Length over the limit is refused before reading anything), so these
    unauthenticated endpoints can't be made to buffer large bodies."""
    declared = request.headers.get("content-length")
    if declared is not None:
        try:
            if int(declared) > MAX_BODY:
                return None
        except ValueError:
            return None
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BODY:
            return None
        chunks.append(chunk)
    return b"".join(chunks)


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
    body = await _read_limited(request)
    if body is None:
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
    body = await _read_limited(request)
    if body is None:
        return error_response(413, "TOO_LARGE", "Request too large.")
    try:
        outcome = handle_payment_webhook(db, body, signature)
    except PaymentWebhookRejected as exc:
        logger.warning("razorpay_webhook_rejected", extra={"reason": str(exc)})
        return error_response(403, "WEBHOOK_REJECTED", "Request rejected.")
    return PlainTextResponse(outcome)
