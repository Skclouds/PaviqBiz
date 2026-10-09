import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.product import ProductCreate, ProductListParams, ProductOut, ProductUpdate
from app.services.context import TenantContext
from app.services.product_service import ProductService

router = APIRouter(prefix="/products", tags=["products"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.PRODUCTS_VIEW))]
CanManage = Annotated[TenantContext, Depends(require_permission(Permission.PRODUCTS_MANAGE))]


@router.get("", response_model=PaginatedResponse[ProductOut])
def list_products(
    params: Annotated[ProductListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[ProductOut]:
    return ProductService(db, ctx).search(params)


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[ProductOut])
def create_product(data: ProductCreate, ctx: CanManage, db: DbSession) -> ApiResponse[ProductOut]:
    service = ProductService(db, ctx)
    product = service.create(data)
    return ApiResponse(data=service.view(product), message="Product added")


@router.get("/{product_id}", response_model=ApiResponse[ProductOut])
def get_product(product_id: uuid.UUID, ctx: CanView, db: DbSession) -> ApiResponse[ProductOut]:
    return ApiResponse(data=(service := ProductService(db, ctx)).view(service.get(product_id)))


@router.patch("/{product_id}", response_model=ApiResponse[ProductOut])
def update_product(
    product_id: uuid.UUID, data: ProductUpdate, ctx: CanManage, db: DbSession
) -> ApiResponse[ProductOut]:
    service = ProductService(db, ctx)
    product = service.update(product_id, data)
    return ApiResponse(data=service.view(product), message="Product updated")


@router.delete("/{product_id}", response_model=ApiResponse[ProductOut])
def archive_product(
    product_id: uuid.UUID, ctx: CanManage, db: DbSession
) -> ApiResponse[ProductOut]:
    """Archives the product. Past sales keep their copy of its name and price."""
    service = ProductService(db, ctx)
    product = service.archive(product_id)
    return ApiResponse(data=service.view(product), message="Product archived")


@router.post("/{product_id}/restore", response_model=ApiResponse[ProductOut])
def restore_product(
    product_id: uuid.UUID, ctx: CanManage, db: DbSession
) -> ApiResponse[ProductOut]:
    service = ProductService(db, ctx)
    product = service.restore(product_id)
    return ApiResponse(data=service.view(product), message="Product restored")
