"""Platform admin console API (Phase 19): PaviqLabs staff only.

Separate from tenant permissions: these routes depend on `require_platform`, which checks the
`platform_admins` table (granted from the command line only). A business owner gets 404 here,
and a platform admin gets no access to any business's data through these routes.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import DbSession, require_platform
from app.core.platform import PlatformPermission
from app.schemas.admin import (
    AdminPlanOut,
    AuditEntryOut,
    BusinessDetailOut,
    BusinessRowOut,
    ExtendTrialIn,
    ManualPaymentIn,
    PlanUpdateIn,
    PlatformOverviewOut,
    ReasonIn,
    SuspendIn,
)
from app.schemas.common import ApiResponse, PaginatedResponse, PaginationMeta
from app.services.admin_service import AdminService
from app.services.context import PlatformContext

router = APIRouter(prefix="/admin", tags=["admin"])


CanViewBusinesses = Annotated[
    PlatformContext, Depends(require_platform(PlatformPermission.BUSINESSES_VIEW))
]
CanManageSubscriptions = Annotated[
    PlatformContext, Depends(require_platform(PlatformPermission.SUBSCRIPTIONS_MANAGE))
]
CanSuspend = Annotated[
    PlatformContext, Depends(require_platform(PlatformPermission.BUSINESSES_SUSPEND))
]
CanManagePlans = Annotated[
    PlatformContext, Depends(require_platform(PlatformPermission.PLANS_MANAGE))
]
CanViewAudit = Annotated[PlatformContext, Depends(require_platform(PlatformPermission.AUDIT_VIEW))]


@router.get("/overview", response_model=ApiResponse[PlatformOverviewOut])
def overview(ctx: CanViewBusinesses, db: DbSession) -> ApiResponse[PlatformOverviewOut]:
    return ApiResponse(data=AdminService(db, ctx).overview())


@router.get("/businesses", response_model=PaginatedResponse[BusinessRowOut])
def list_businesses(
    ctx: CanViewBusinesses,
    db: DbSession,
    search: Annotated[str | None, Query(max_length=100)] = None,
    status: Annotated[str | None, Query(pattern="^(TRIALING|ACTIVE|PAST_DUE|SUSPENDED)$")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> PaginatedResponse[BusinessRowOut]:
    rows, total = AdminService(db, ctx).list_businesses(
        search=search, status=status, page=page, page_size=page_size
    )
    return PaginatedResponse(
        data=rows, pagination=PaginationMeta.build(page=page, page_size=page_size, total=total)
    )


@router.get("/businesses/{organization_id}", response_model=ApiResponse[BusinessDetailOut])
def business_detail(
    organization_id: uuid.UUID, ctx: CanViewBusinesses, db: DbSession
) -> ApiResponse[BusinessDetailOut]:
    return ApiResponse(data=AdminService(db, ctx).business(organization_id))


@router.post(
    "/businesses/{organization_id}/extend-trial", response_model=ApiResponse[BusinessDetailOut]
)
def extend_trial(
    organization_id: uuid.UUID, data: ExtendTrialIn, ctx: CanManageSubscriptions, db: DbSession
) -> ApiResponse[BusinessDetailOut]:
    result = AdminService(db, ctx).extend_trial(organization_id, data)
    return ApiResponse(data=result, message="Trial extended.")


@router.post(
    "/businesses/{organization_id}/payments", response_model=ApiResponse[BusinessDetailOut]
)
def record_payment(
    organization_id: uuid.UUID, data: ManualPaymentIn, ctx: CanManageSubscriptions, db: DbSession
) -> ApiResponse[BusinessDetailOut]:
    """A bank transfer received outside Razorpay, or a complimentary period (amount 0)."""
    result = AdminService(db, ctx).record_payment(organization_id, data)
    return ApiResponse(data=result, message="Payment recorded.")


@router.post("/businesses/{organization_id}/suspend", response_model=ApiResponse[BusinessDetailOut])
def suspend_business(
    organization_id: uuid.UUID, data: SuspendIn, ctx: CanSuspend, db: DbSession
) -> ApiResponse[BusinessDetailOut]:
    result = AdminService(db, ctx).suspend(organization_id, data.reason)
    return ApiResponse(data=result, message="Business suspended.")


@router.post(
    "/businesses/{organization_id}/unsuspend", response_model=ApiResponse[BusinessDetailOut]
)
def unsuspend_business(
    organization_id: uuid.UUID, data: ReasonIn, ctx: CanSuspend, db: DbSession
) -> ApiResponse[BusinessDetailOut]:
    result = AdminService(db, ctx).unsuspend(organization_id, data.note)
    return ApiResponse(data=result, message="Suspension lifted.")


@router.get("/plans", response_model=ApiResponse[list[AdminPlanOut]])
def list_plans(ctx: CanViewBusinesses, db: DbSession) -> ApiResponse[list[AdminPlanOut]]:
    return ApiResponse(data=AdminService(db, ctx).plans())


@router.patch("/plans/{plan_id}", response_model=ApiResponse[list[AdminPlanOut]])
def update_plan(
    plan_id: uuid.UUID, data: PlanUpdateIn, ctx: CanManagePlans, db: DbSession
) -> ApiResponse[list[AdminPlanOut]]:
    """New prices apply to payments made from now on; periods already paid are unaffected."""
    return ApiResponse(data=AdminService(db, ctx).update_plan(plan_id, data), message="Plan saved.")


@router.get("/audit", response_model=ApiResponse[list[AuditEntryOut]])
def audit_log(
    ctx: CanViewAudit,
    db: DbSession,
    organization_id: Annotated[uuid.UUID | None, Query()] = None,
) -> ApiResponse[list[AuditEntryOut]]:
    return ApiResponse(data=AdminService(db, ctx).audit_log(organization_id=organization_id))
