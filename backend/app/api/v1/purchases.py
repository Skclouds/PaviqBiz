import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import DbSession, require_permission
from app.billing.plans import Feature
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.organization import ActivityOut
from app.schemas.payment import VoidPaymentIn
from app.schemas.purchase import (
    CancelPurchaseIn,
    PurchaseIn,
    PurchaseListParams,
    PurchaseOut,
    PurchasePreviewOut,
    PurchaseSummaryOut,
    PurchaseTotals,
    PurchaseTotalsParams,
    SupplierPaymentIn,
)
from app.services.context import TenantContext
from app.services.purchase_service import PurchaseService

router = APIRouter(prefix="/purchases", tags=["purchases"])
payments_router = APIRouter(prefix="/supplier-payments", tags=["purchases"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.PURCHASES_VIEW))]
# Recording and changing needs a plan with suppliers & purchases (Phase 19); viewing never does.
CanManage = Annotated[
    TenantContext,
    Depends(require_permission(Permission.PURCHASES_MANAGE, feature=Feature.PURCHASES)),
]


@router.get("", response_model=PaginatedResponse[PurchaseSummaryOut])
def list_purchases(
    params: Annotated[PurchaseListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[PurchaseSummaryOut]:
    return PurchaseService(db, ctx).search(params)


@router.get("/summary", response_model=ApiResponse[PurchaseTotals])
def purchases_summary(
    params: Annotated[PurchaseTotalsParams, Query()], ctx: CanView, db: DbSession
) -> ApiResponse[PurchaseTotals]:
    """Totals over completed bills, optionally for one supplier and/or a date range."""
    return ApiResponse(data=PurchaseService(db, ctx).totals(params))


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[PurchaseOut])
def create_purchase(data: PurchaseIn, ctx: CanManage, db: DbSession) -> ApiResponse[PurchaseOut]:
    """Records a supplier's bill: stock comes in, costs update, GST paid is recorded."""
    purchase = PurchaseService(db, ctx).create(data)
    return ApiResponse(
        data=PurchaseOut.model_validate(purchase),
        message=f"Purchase {purchase.display_number} saved",
    )


@router.post("/preview", response_model=ApiResponse[PurchasePreviewOut])
def preview_purchase(
    data: PurchaseIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PurchasePreviewOut]:
    """Totals and GST for a bill before it's saved (Android app). Saves nothing."""
    return ApiResponse(data=PurchaseService(db, ctx).preview(data))


@router.get("/{purchase_id}", response_model=ApiResponse[PurchaseOut])
def get_purchase(purchase_id: uuid.UUID, ctx: CanView, db: DbSession) -> ApiResponse[PurchaseOut]:
    return ApiResponse(data=PurchaseOut.model_validate(PurchaseService(db, ctx).get(purchase_id)))


@router.put("/{purchase_id}", response_model=ApiResponse[PurchaseOut])
def replace_purchase(
    purchase_id: uuid.UUID, data: PurchaseIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PurchaseOut]:
    """Replaces the bill's supplier, details and lines. Not allowed once paid or cancelled."""
    purchase = PurchaseService(db, ctx).replace(purchase_id, data)
    return ApiResponse(data=PurchaseOut.model_validate(purchase), message="Purchase updated")


@router.post("/{purchase_id}/cancel", response_model=ApiResponse[PurchaseOut])
def cancel_purchase(
    purchase_id: uuid.UUID, data: CancelPurchaseIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PurchaseOut]:
    """Cancels the bill and takes its stock back out. Not allowed while payments are recorded."""
    purchase = PurchaseService(db, ctx).cancel(purchase_id, data.reason)
    return ApiResponse(data=PurchaseOut.model_validate(purchase), message="Purchase cancelled")


@router.post(
    "/{purchase_id}/payments",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[PurchaseOut],
)
def pay_supplier(
    purchase_id: uuid.UUID, data: SupplierPaymentIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PurchaseOut]:
    """Records money paid to the supplier against this bill."""
    purchase = PurchaseService(db, ctx).pay(purchase_id, data)
    return ApiResponse(data=PurchaseOut.model_validate(purchase), message="Payment recorded")


@router.get("/{purchase_id}/activity", response_model=ApiResponse[list[ActivityOut]])
def purchase_activity(
    purchase_id: uuid.UUID, ctx: CanView, db: DbSession
) -> ApiResponse[list[ActivityOut]]:
    return ApiResponse(data=PurchaseService(db, ctx).activity(purchase_id))


@payments_router.post("/{payment_id}/void", response_model=ApiResponse[PurchaseOut])
def void_supplier_payment(
    payment_id: uuid.UUID, data: VoidPaymentIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PurchaseOut]:
    purchase = PurchaseService(db, ctx).void_payment(payment_id, data.reason)
    return ApiResponse(data=PurchaseOut.model_validate(purchase), message="Payment voided")
