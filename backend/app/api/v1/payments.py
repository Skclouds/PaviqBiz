import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.dependencies import DbSession, require_permission
from app.api.v1.documents import pdf_response
from app.core.permissions import Permission
from app.documents.receipt_pdf import build_receipt_pdf, receipt_number
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.payment import (
    PaymentListParams,
    PaymentOut,
    PaymentsSummary,
    PaymentSummaryParams,
    VoidPaymentIn,
)
from app.schemas.sale import SaleOut
from app.services.context import TenantContext
from app.services.payment_service import PaymentService

router = APIRouter(prefix="/payments", tags=["payments"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.PAYMENTS_VIEW))]
CanVoid = Annotated[TenantContext, Depends(require_permission(Permission.PAYMENTS_VOID))]


@router.get("", response_model=PaginatedResponse[PaymentOut])
def list_payments(
    params: Annotated[PaymentListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[PaymentOut]:
    return PaymentService(db, ctx).search(params)


@router.get("/summary", response_model=ApiResponse[PaymentsSummary])
def payments_summary(
    params: Annotated[PaymentSummaryParams, Query()], ctx: CanView, db: DbSession
) -> ApiResponse[PaymentsSummary]:
    """Money received (non-voided payments), with a breakdown by method."""
    return ApiResponse(data=PaymentService(db, ctx).summary(params))


@router.get(
    "/{payment_id}/receipt.pdf",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}, "description": "The receipt PDF"}},
)
def payment_receipt_pdf(
    payment_id: uuid.UUID, ctx: CanView, db: DbSession, download: bool = False
) -> Response:
    """A receipt for one payment (voided ones are marked)."""
    payment = PaymentService(db, ctx).get(payment_id)
    filename = f"Receipt-{receipt_number(payment)}.pdf"
    return pdf_response(build_receipt_pdf(payment), filename, download=download)


@router.post("/{payment_id}/void", response_model=ApiResponse[SaleOut])
def void_payment(
    payment_id: uuid.UUID, data: VoidPaymentIn, ctx: CanVoid, db: DbSession
) -> ApiResponse[SaleOut]:
    """Voids a payment (kept for the record, no longer counted). Returns the updated sale."""
    sale = PaymentService(db, ctx).void(payment_id, data.reason)
    return ApiResponse(data=SaleOut.model_validate(sale), message="Payment voided")
