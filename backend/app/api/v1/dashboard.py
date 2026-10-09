from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.common import ApiResponse
from app.schemas.dashboard import DashboardOut, DashboardParams
from app.services.context import TenantContext
from app.services.dashboard_service import DashboardService

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

# Any member can open the dashboard; each section is filtered by the caller's permissions.
Member = Annotated[TenantContext, Depends(require_permission(Permission.ORGANIZATION_VIEW))]


@router.get("", response_model=ApiResponse[DashboardOut])
def dashboard(
    params: Annotated[DashboardParams, Query()], ctx: Member, db: DbSession
) -> ApiResponse[DashboardOut]:
    """Key numbers for a period (default: this month so far) plus open dues and stock alerts."""
    return ApiResponse(data=DashboardService(db, ctx).overview(params))
