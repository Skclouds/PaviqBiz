"""The business's own PaviqBiz plan and billing (Phase 19). Owners only."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.dependencies import DbSession, require_permission
from app.api.v1.documents import pdf_response
from app.core.exceptions import NotFoundError
from app.core.permissions import Permission
from app.documents.billing_invoice_pdf import render_billing_invoice
from app.models.billing import BillingPaymentStatus
from app.schemas.billing import (
    BillingPaymentOut,
    BillingSummaryOut,
    CheckoutIn,
    CheckoutOut,
    FailureIn,
    PaymentResultOut,
    VerifyIn,
)
from app.schemas.common import ApiResponse
from app.services.billing_service import BillingService
from app.services.context import TenantContext

router = APIRouter(prefix="/billing", tags=["billing"])

CanManage = Annotated[TenantContext, Depends(require_permission(Permission.BILLING_MANAGE))]


@router.get("", response_model=ApiResponse[BillingSummaryOut])
def billing_summary(ctx: CanManage, db: DbSession) -> ApiResponse[BillingSummaryOut]:
    """Current plan and status, usage against limits, plans on offer and what each would cost."""
    return ApiResponse(data=BillingService(db, ctx).summary())


@router.get("/payments", response_model=ApiResponse[list[BillingPaymentOut]])
def billing_payments(ctx: CanManage, db: DbSession) -> ApiResponse[list[BillingPaymentOut]]:
    """Billing history (paid and failed payments), newest first."""
    return ApiResponse(data=BillingService(db, ctx).list_payments())


@router.post(
    "/checkout", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[CheckoutOut]
)
def start_checkout(data: CheckoutIn, ctx: CanManage, db: DbSession) -> ApiResponse[CheckoutOut]:
    """Creates a payment order for the chosen plan. The amount is worked out here, never taken
    from the browser. Nothing is granted until the payment is confirmed."""
    return ApiResponse(data=BillingService(db, ctx).checkout(data))


@router.post("/payments/{payment_id}/verify", response_model=ApiResponse[PaymentResultOut])
def verify_payment(
    payment_id: uuid.UUID, data: VerifyIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PaymentResultOut]:
    """Confirms a completed checkout (signature + Razorpay's own record). Safe to repeat."""
    result = BillingService(db, ctx).verify(payment_id, data)
    return ApiResponse(data=result, message="Payment received. Thank you!")


@router.post("/payments/{payment_id}/failed", response_model=ApiResponse[BillingPaymentOut])
def report_failed_payment(
    payment_id: uuid.UUID, data: FailureIn, ctx: CanManage, db: DbSession
) -> ApiResponse[BillingPaymentOut]:
    return ApiResponse(data=BillingService(db, ctx).report_failure(payment_id, data.reason))


@router.get("/payments/{payment_id}/invoice.pdf")
def billing_invoice_pdf(
    payment_id: uuid.UUID,
    ctx: CanManage,
    db: DbSession,
    download: Annotated[bool, Query()] = False,
) -> Response:
    payment = BillingService(db, ctx).get_payment(payment_id)
    if payment.status is not BillingPaymentStatus.PAID:
        raise NotFoundError(
            "There's no invoice for this payment because it wasn't completed.",
            code="BILLING_INVOICE_NOT_FOUND",
        )
    name = (payment.invoice_number or f"receipt-{payment.id.hex[:8]}").replace("/", "-")
    return pdf_response(render_billing_invoice(payment), f"PaviqBiz-{name}.pdf", download=download)
