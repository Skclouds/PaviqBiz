import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.inventory import (
    AdjustResult,
    InventoryListParams,
    InventorySummary,
    InventoryTransactionOut,
    StockAdjustIn,
)
from app.schemas.product import ProductOut
from app.services.context import TenantContext
from app.services.inventory_service import InventoryService

router = APIRouter(prefix="/inventory", tags=["inventory"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.INVENTORY_VIEW))]
# "add" needs inventory:receive, "remove"/"set" need inventory:adjust (checked in the service).
CanReceive = Annotated[TenantContext, Depends(require_permission(Permission.INVENTORY_RECEIVE))]


@router.get("", response_model=PaginatedResponse[ProductOut])
def list_stock(
    params: Annotated[InventoryListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[ProductOut]:
    """Active products that track stock. status=low / out for alerts."""
    return InventoryService(db, ctx).search(params)


@router.get("/summary", response_model=ApiResponse[InventorySummary])
def stock_summary(ctx: CanView, db: DbSession) -> ApiResponse[InventorySummary]:
    return ApiResponse(data=InventoryService(db, ctx).summary())


@router.post("/{product_id}/adjust", response_model=ApiResponse[AdjustResult])
def adjust_stock(
    product_id: uuid.UUID, data: StockAdjustIn, ctx: CanReceive, db: DbSession
) -> ApiResponse[AdjustResult]:
    service = InventoryService(db, ctx)
    product, tx = service.adjust(product_id, data)
    return ApiResponse(
        data=AdjustResult(
            product=service.view(product),
            transaction=service.transaction_view(tx) if tx else None,
        ),
        message="Stock updated" if tx else "Stock already matches",
    )


@router.get("/{product_id}/transactions", response_model=PaginatedResponse[InventoryTransactionOut])
def stock_history(
    product_id: uuid.UUID,
    ctx: CanView,
    db: DbSession,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> PaginatedResponse[InventoryTransactionOut]:
    """The product's stock ledger, newest first."""
    return InventoryService(db, ctx).transactions(product_id, page=page, page_size=page_size)
