import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.dependencies import DbSession, require_permission
from app.api.v1.documents import pdf_response
from app.core.permissions import Permission
from app.documents.statement_pdf import build_statement_pdf
from app.schemas.collection import (
    CollectionListParams,
    CollectionRow,
    CollectionsSummary,
    CustomerCollectionsOut,
    FollowUpIn,
    FollowUpOut,
    PromiseIn,
    PromiseOut,
    ReasonIn,
    ReminderOut,
    ReminderParams,
    StatementOut,
    StatementParams,
    StatementPdfParams,
)
from app.schemas.common import ApiResponse, PaginatedResponse
from app.services.collection_service import CollectionService
from app.services.context import TenantContext

router = APIRouter(tags=["collections"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.COLLECTIONS_VIEW))]
CanManage = Annotated[TenantContext, Depends(require_permission(Permission.COLLECTIONS_MANAGE))]


@router.get("/collections", response_model=PaginatedResponse[CollectionRow])
def collections_worklist(
    params: Annotated[CollectionListParams, Query()], ctx: CanView, db: DbSession
) -> PaginatedResponse[CollectionRow]:
    """Customers who owe money, with overdue amounts, last contact and promise status."""
    return CollectionService(db, ctx).worklist(params)


@router.get("/collections/summary", response_model=ApiResponse[CollectionsSummary])
def collections_summary(ctx: CanView, db: DbSession) -> ApiResponse[CollectionsSummary]:
    return ApiResponse(data=CollectionService(db, ctx).summary())


@router.post("/collections/promises/{promise_id}/cancel", response_model=ApiResponse[PromiseOut])
def cancel_promise(
    promise_id: uuid.UUID, data: ReasonIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PromiseOut]:
    promise = CollectionService(db, ctx).cancel_promise(promise_id, data.reason)
    return ApiResponse(data=promise, message="Promise withdrawn")


@router.get("/customers/{customer_id}/statement", response_model=ApiResponse[StatementOut])
def customer_statement(
    customer_id: uuid.UUID,
    params: Annotated[StatementParams, Query()],
    ctx: CanView,
    db: DbSession,
) -> ApiResponse[StatementOut]:
    """Opening balance, invoices and payments with a running balance, open invoices, ageing."""
    return ApiResponse(data=CollectionService(db, ctx).statement(customer_id, params))


@router.get(
    "/customers/{customer_id}/statement.pdf",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}, "description": "The statement PDF"}},
)
def customer_statement_pdf(
    customer_id: uuid.UUID,
    params: Annotated[StatementPdfParams, Query()],
    ctx: CanView,
    db: DbSession,
) -> Response:
    statement = CollectionService(db, ctx).statement(customer_id, params)
    pdf = build_statement_pdf(statement, ctx.organization)
    name = f"Statement-{statement.customer.name}-{statement.date_to.isoformat()}.pdf"
    return pdf_response(pdf, name, download=params.download)


@router.get(
    "/customers/{customer_id}/collections", response_model=ApiResponse[CustomerCollectionsOut]
)
def customer_collections(
    customer_id: uuid.UUID, ctx: CanView, db: DbSession
) -> ApiResponse[CustomerCollectionsOut]:
    return ApiResponse(data=CollectionService(db, ctx).overview(customer_id))


@router.post(
    "/customers/{customer_id}/promises",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[PromiseOut],
)
def create_promise(
    customer_id: uuid.UUID, data: PromiseIn, ctx: CanManage, db: DbSession
) -> ApiResponse[PromiseOut]:
    """Records a promise to pay. Replaces the customer's pending promise, if any."""
    promise = CollectionService(db, ctx).create_promise(customer_id, data)
    return ApiResponse(data=promise, message="Promise recorded")


@router.post(
    "/customers/{customer_id}/followups",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[FollowUpOut],
)
def log_followup(
    customer_id: uuid.UUID, data: FollowUpIn, ctx: CanManage, db: DbSession
) -> ApiResponse[FollowUpOut]:
    followup = CollectionService(db, ctx).log_followup(customer_id, data)
    return ApiResponse(data=followup, message="Follow-up saved")


@router.get("/customers/{customer_id}/reminder", response_model=ApiResponse[ReminderOut])
def prepare_reminder(
    customer_id: uuid.UUID,
    params: Annotated[ReminderParams, Query()],
    ctx: CanManage,
    db: DbSession,
) -> ApiResponse[ReminderOut]:
    """A payment reminder to review and send yourself. Nothing is sent by PaviqBiz."""
    return ApiResponse(data=CollectionService(db, ctx).reminder(customer_id, params.tone))
