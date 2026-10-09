import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.customer import (
    CustomerCreate,
    CustomerFacets,
    CustomerListParams,
    CustomerOut,
    CustomerUpdate,
)
from app.schemas.organization import ActivityOut
from app.services.context import TenantContext
from app.services.customer_service import CustomerService

router = APIRouter(prefix="/customers", tags=["customers"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.CUSTOMERS_VIEW))]
CanCreate = Annotated[TenantContext, Depends(require_permission(Permission.CUSTOMERS_CREATE))]
CanUpdate = Annotated[TenantContext, Depends(require_permission(Permission.CUSTOMERS_UPDATE))]
CanDelete = Annotated[TenantContext, Depends(require_permission(Permission.CUSTOMERS_DELETE))]


@router.get("", response_model=PaginatedResponse[CustomerOut])
def list_customers(
    params: Annotated[CustomerListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[CustomerOut]:
    return CustomerService(db, ctx).search(params)


@router.get("/facets", response_model=ApiResponse[CustomerFacets])
def customer_facets(ctx: CanView, db: DbSession) -> ApiResponse[CustomerFacets]:
    return ApiResponse(data=CustomerService(db, ctx).facets())


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[CustomerOut])
def create_customer(
    data: CustomerCreate, ctx: CanCreate, db: DbSession
) -> ApiResponse[CustomerOut]:
    customer = CustomerService(db, ctx).create(data)
    return ApiResponse(data=CustomerOut.model_validate(customer), message="Customer added")


@router.get("/{customer_id}", response_model=ApiResponse[CustomerOut])
def get_customer(customer_id: uuid.UUID, ctx: CanView, db: DbSession) -> ApiResponse[CustomerOut]:
    return ApiResponse(data=CustomerOut.model_validate(CustomerService(db, ctx).get(customer_id)))


@router.patch("/{customer_id}", response_model=ApiResponse[CustomerOut])
def update_customer(
    customer_id: uuid.UUID, data: CustomerUpdate, ctx: CanUpdate, db: DbSession
) -> ApiResponse[CustomerOut]:
    customer = CustomerService(db, ctx).update(customer_id, data)
    return ApiResponse(data=CustomerOut.model_validate(customer), message="Customer updated")


@router.delete("/{customer_id}", response_model=ApiResponse[CustomerOut])
def archive_customer(
    customer_id: uuid.UUID, ctx: CanDelete, db: DbSession
) -> ApiResponse[CustomerOut]:
    """Archives (soft-deletes) the customer; their history is kept and they can be restored."""
    customer = CustomerService(db, ctx).archive(customer_id)
    return ApiResponse(data=CustomerOut.model_validate(customer), message="Customer archived")


@router.post("/{customer_id}/restore", response_model=ApiResponse[CustomerOut])
def restore_customer(
    customer_id: uuid.UUID, ctx: CanDelete, db: DbSession
) -> ApiResponse[CustomerOut]:
    customer = CustomerService(db, ctx).restore(customer_id)
    return ApiResponse(data=CustomerOut.model_validate(customer), message="Customer restored")


@router.get("/{customer_id}/activity", response_model=ApiResponse[list[ActivityOut]])
def customer_activity(
    customer_id: uuid.UUID, ctx: CanView, db: DbSession
) -> ApiResponse[list[ActivityOut]]:
    return ApiResponse(data=CustomerService(db, ctx).activity(customer_id))
