import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import DbSession, require_permission
from app.billing.plans import Feature
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.organization import ActivityOut
from app.schemas.purchase import SupplierPaymentOut
from app.schemas.supplier import (
    SupplierCreate,
    SupplierListParams,
    SupplierOut,
    SupplierTotals,
    SupplierUpdate,
)
from app.services.context import TenantContext
from app.services.supplier_service import SupplierService

router = APIRouter(prefix="/suppliers", tags=["suppliers"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.SUPPLIERS_VIEW))]
# Recording and changing needs a plan with suppliers & purchases (Phase 19); viewing never does.
CanManage = Annotated[
    TenantContext,
    Depends(require_permission(Permission.SUPPLIERS_MANAGE, feature=Feature.PURCHASES)),
]
CanViewPurchases = Annotated[TenantContext, Depends(require_permission(Permission.PURCHASES_VIEW))]


@router.get("", response_model=PaginatedResponse[SupplierOut])
def list_suppliers(
    params: Annotated[SupplierListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[SupplierOut]:
    return SupplierService(db, ctx).search(params)


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[SupplierOut])
def create_supplier(
    data: SupplierCreate, ctx: CanManage, db: DbSession
) -> ApiResponse[SupplierOut]:
    service = SupplierService(db, ctx)
    return ApiResponse(data=service.view(service.create(data)), message="Supplier added")


@router.get("/{supplier_id}", response_model=ApiResponse[SupplierOut])
def get_supplier(supplier_id: uuid.UUID, ctx: CanView, db: DbSession) -> ApiResponse[SupplierOut]:
    service = SupplierService(db, ctx)
    return ApiResponse(data=service.view(service.get(supplier_id)))


@router.patch("/{supplier_id}", response_model=ApiResponse[SupplierOut])
def update_supplier(
    supplier_id: uuid.UUID, data: SupplierUpdate, ctx: CanManage, db: DbSession
) -> ApiResponse[SupplierOut]:
    service = SupplierService(db, ctx)
    supplier = service.update(supplier_id, data)
    return ApiResponse(data=service.view(supplier), message="Supplier updated")


@router.delete("/{supplier_id}", response_model=ApiResponse[SupplierOut])
def archive_supplier(
    supplier_id: uuid.UUID, ctx: CanManage, db: DbSession
) -> ApiResponse[SupplierOut]:
    """Archives the supplier. Their bills and payments are kept; they can be restored."""
    service = SupplierService(db, ctx)
    supplier = service.archive(supplier_id)
    return ApiResponse(data=service.view(supplier), message="Supplier archived")


@router.post("/{supplier_id}/restore", response_model=ApiResponse[SupplierOut])
def restore_supplier(
    supplier_id: uuid.UUID, ctx: CanManage, db: DbSession
) -> ApiResponse[SupplierOut]:
    service = SupplierService(db, ctx)
    supplier = service.restore(supplier_id)
    return ApiResponse(data=service.view(supplier), message="Supplier restored")


@router.get("/{supplier_id}/totals", response_model=ApiResponse[SupplierTotals])
def supplier_totals(
    supplier_id: uuid.UUID, ctx: CanViewPurchases, db: DbSession
) -> ApiResponse[SupplierTotals]:
    """Bills, amount bought, paid and still owed (completed bills, all time)."""
    return ApiResponse(data=SupplierService(db, ctx).totals(supplier_id))


@router.get("/{supplier_id}/payments", response_model=PaginatedResponse[SupplierPaymentOut])
def supplier_payments(
    supplier_id: uuid.UUID,
    ctx: CanViewPurchases,
    db: DbSession,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> PaginatedResponse[SupplierPaymentOut]:
    return SupplierService(db, ctx).payments(supplier_id, page=page, page_size=page_size)


@router.get("/{supplier_id}/activity", response_model=ApiResponse[list[ActivityOut]])
def supplier_activity(
    supplier_id: uuid.UUID, ctx: CanView, db: DbSession
) -> ApiResponse[list[ActivityOut]]:
    return ApiResponse(data=SupplierService(db, ctx).activity(supplier_id))
