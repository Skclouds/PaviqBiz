import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.expense import (
    CategoryIn,
    CategoryOut,
    ExpenseCreate,
    ExpenseListParams,
    ExpenseOut,
    ExpenseSummary,
    ExpenseSummaryParams,
    ExpenseUpdate,
)
from app.services.context import TenantContext
from app.services.expense_service import ExpenseService

router = APIRouter(tags=["expenses"])

# Anyone who can record expenses can list/see them; STAFF only see their own (service-enforced).
CanUse = Annotated[TenantContext, Depends(require_permission(Permission.EXPENSES_CREATE))]
CanManage = Annotated[TenantContext, Depends(require_permission(Permission.EXPENSES_MANAGE))]


# ---- expenses ------------------------------------------------------------------------------


@router.get("/expenses", response_model=PaginatedResponse[ExpenseOut])
def list_expenses(
    params: Annotated[ExpenseListParams, Query()], ctx: CanUse, db: DbSession
) -> PaginatedResponse[ExpenseOut]:
    return ExpenseService(db, ctx).search(params)


@router.get("/expenses/summary", response_model=ApiResponse[ExpenseSummary])
def expense_summary(
    params: Annotated[ExpenseSummaryParams, Query()], ctx: CanUse, db: DbSession
) -> ApiResponse[ExpenseSummary]:
    return ApiResponse(data=ExpenseService(db, ctx).summary(params))


@router.post(
    "/expenses", status_code=status.HTTP_201_CREATED, response_model=ApiResponse[ExpenseOut]
)
def create_expense(data: ExpenseCreate, ctx: CanUse, db: DbSession) -> ApiResponse[ExpenseOut]:
    expense = ExpenseService(db, ctx).create(data)
    return ApiResponse(data=ExpenseOut.model_validate(expense), message="Expense added")


@router.get("/expenses/{expense_id}", response_model=ApiResponse[ExpenseOut])
def get_expense(expense_id: uuid.UUID, ctx: CanUse, db: DbSession) -> ApiResponse[ExpenseOut]:
    return ApiResponse(data=ExpenseOut.model_validate(ExpenseService(db, ctx).get(expense_id)))


@router.patch("/expenses/{expense_id}", response_model=ApiResponse[ExpenseOut])
def update_expense(
    expense_id: uuid.UUID, data: ExpenseUpdate, ctx: CanManage, db: DbSession
) -> ApiResponse[ExpenseOut]:
    expense = ExpenseService(db, ctx).update(expense_id, data)
    return ApiResponse(data=ExpenseOut.model_validate(expense), message="Expense updated")


@router.delete("/expenses/{expense_id}", response_model=ApiResponse[None])
def delete_expense(expense_id: uuid.UUID, ctx: CanManage, db: DbSession) -> ApiResponse[None]:
    ExpenseService(db, ctx).delete(expense_id)
    return ApiResponse(data=None, message="Expense deleted")


# ---- categories ----------------------------------------------------------------------------


@router.get("/expense-categories", response_model=ApiResponse[list[CategoryOut]])
def list_categories(
    ctx: CanUse, db: DbSession, include_archived: bool = False
) -> ApiResponse[list[CategoryOut]]:
    categories = ExpenseService(db, ctx).list_categories(include_archived=include_archived)
    return ApiResponse(data=[CategoryOut.model_validate(c) for c in categories])


@router.post(
    "/expense-categories",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[CategoryOut],
)
def create_category(data: CategoryIn, ctx: CanManage, db: DbSession) -> ApiResponse[CategoryOut]:
    category = ExpenseService(db, ctx).create_category(data.name)
    return ApiResponse(data=CategoryOut.model_validate(category), message="Category added")


@router.patch("/expense-categories/{category_id}", response_model=ApiResponse[CategoryOut])
def rename_category(
    category_id: uuid.UUID, data: CategoryIn, ctx: CanManage, db: DbSession
) -> ApiResponse[CategoryOut]:
    category = ExpenseService(db, ctx).rename_category(category_id, data.name)
    return ApiResponse(data=CategoryOut.model_validate(category), message="Category renamed")


@router.delete("/expense-categories/{category_id}", response_model=ApiResponse[CategoryOut])
def archive_category(
    category_id: uuid.UUID, ctx: CanManage, db: DbSession
) -> ApiResponse[CategoryOut]:
    category = ExpenseService(db, ctx).set_category_archived(category_id, True)
    return ApiResponse(data=CategoryOut.model_validate(category), message="Category archived")


@router.post("/expense-categories/{category_id}/restore", response_model=ApiResponse[CategoryOut])
def restore_category(
    category_id: uuid.UUID, ctx: CanManage, db: DbSession
) -> ApiResponse[CategoryOut]:
    category = ExpenseService(db, ctx).set_category_archived(category_id, False)
    return ApiResponse(data=CategoryOut.model_validate(category), message="Category restored")
