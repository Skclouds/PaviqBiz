import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.dependencies import DbSession, require_permission
from app.api.v1.documents import pdf_response
from app.core.permissions import Permission
from app.documents.invoice_pdf import build_invoice_pdf
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.organization import ActivityOut
from app.schemas.payment import PaymentIn
from app.schemas.sale import (
    CancelSaleIn,
    SaleIn,
    SaleListParams,
    SaleOut,
    SalePreviewOut,
    SalesSummaryParams,
    SalesTotals,
    SaleSummaryOut,
)
from app.services.context import TenantContext
from app.services.payment_service import PaymentService
from app.services.sale_service import SaleService

router = APIRouter(prefix="/sales", tags=["sales"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.SALES_VIEW))]
CanCreate = Annotated[TenantContext, Depends(require_permission(Permission.SALES_CREATE))]
CanUpdate = Annotated[TenantContext, Depends(require_permission(Permission.SALES_UPDATE))]
CanCancel = Annotated[TenantContext, Depends(require_permission(Permission.SALES_CANCEL))]
CanTakePayment = Annotated[TenantContext, Depends(require_permission(Permission.PAYMENTS_CREATE))]


@router.get("", response_model=PaginatedResponse[SaleSummaryOut])
def list_sales(
    params: Annotated[SaleListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[SaleSummaryOut]:
    return SaleService(db, ctx).search(params)


@router.get("/summary", response_model=ApiResponse[SalesTotals])
def sales_summary(
    params: Annotated[SalesSummaryParams, Query()], ctx: CanView, db: DbSession
) -> ApiResponse[SalesTotals]:
    """Totals over completed sales, optionally for one customer and/or a date range."""
    return ApiResponse(data=SaleService(db, ctx).totals(params))


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[SaleOut])
def create_sale(data: SaleIn, ctx: CanCreate, db: DbSession) -> ApiResponse[SaleOut]:
    sale = SaleService(db, ctx).create(data)
    return ApiResponse(
        data=SaleOut.model_validate(sale), message=f"Sale {sale.display_number} saved"
    )


@router.post("/preview", response_model=ApiResponse[SalePreviewOut])
def preview_sale(data: SaleIn, ctx: CanCreate, db: DbSession) -> ApiResponse[SalePreviewOut]:
    """Totals and GST for a sale before it's saved (Android app). Saves nothing."""
    return ApiResponse(data=SaleService(db, ctx).preview(data))


@router.get("/{sale_id}", response_model=ApiResponse[SaleOut])
def get_sale(sale_id: uuid.UUID, ctx: CanView, db: DbSession) -> ApiResponse[SaleOut]:
    return ApiResponse(data=SaleOut.model_validate(SaleService(db, ctx).get(sale_id)))


@router.get(
    "/{sale_id}/invoice.pdf",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}, "description": "The invoice PDF"}},
)
def sale_invoice_pdf(
    sale_id: uuid.UUID, ctx: CanView, db: DbSession, download: bool = False
) -> Response:
    """The sale's invoice as a PDF, built from the saved sale (cancelled ones are marked)."""
    sale = SaleService(db, ctx).get(sale_id)
    pdf = build_invoice_pdf(sale, ctx.organization)
    return pdf_response(pdf, f"Invoice-{sale.invoice_number}.pdf", download=download)


@router.put("/{sale_id}", response_model=ApiResponse[SaleOut])
def replace_sale(
    sale_id: uuid.UUID, data: SaleIn, ctx: CanUpdate, db: DbSession
) -> ApiResponse[SaleOut]:
    """Replaces the sale's customer, dates, notes and lines. Not allowed once paid or cancelled."""
    sale = SaleService(db, ctx).replace(sale_id, data)
    return ApiResponse(data=SaleOut.model_validate(sale), message="Sale updated")


@router.post("/{sale_id}/cancel", response_model=ApiResponse[SaleOut])
def cancel_sale(
    sale_id: uuid.UUID, data: CancelSaleIn, ctx: CanCancel, db: DbSession
) -> ApiResponse[SaleOut]:
    sale = SaleService(db, ctx).cancel(sale_id, data.reason)
    return ApiResponse(data=SaleOut.model_validate(sale), message="Sale cancelled")


@router.post(
    "/{sale_id}/payments", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[SaleOut]
)
def record_payment(
    sale_id: uuid.UUID, data: PaymentIn, ctx: CanTakePayment, db: DbSession
) -> ApiResponse[SaleOut]:
    """Records money received against this sale. Returns the updated sale (with payments)."""
    sale = PaymentService(db, ctx).record(sale_id, data)
    return ApiResponse(data=SaleOut.model_validate(sale), message="Payment recorded")


@router.get("/{sale_id}/activity", response_model=ApiResponse[list[ActivityOut]])
def sale_activity(
    sale_id: uuid.UUID, ctx: CanView, db: DbSession
) -> ApiResponse[list[ActivityOut]]:
    return ApiResponse(data=SaleService(db, ctx).activity(sale_id))
