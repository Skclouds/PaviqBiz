"""Aggregates all /api/v1 routers. Feature routers (auth, customers, ...) are added per phase."""

from fastapi import APIRouter

from app.api.dependencies import AppSettings
from app.api.v1 import (
    admin,
    assistant,
    auth,
    billing,
    collections,
    customers,
    dashboard,
    expenses,
    imports,
    inventory,
    invitations,
    messaging,
    mobile_auth,
    organizations,
    payments,
    products,
    public,
    purchases,
    reports,
    sales,
    suppliers,
    tasks,
    webhooks,
)
from app.schemas.common import ApiResponse
from app.schemas.system import ApiInfo

api_router = APIRouter()


@api_router.get("/", response_model=ApiResponse[ApiInfo], tags=["meta"])
def api_info(settings: AppSettings) -> ApiResponse[ApiInfo]:
    return ApiResponse(
        data=ApiInfo(
            name=settings.APP_NAME,
            version=settings.APP_VERSION,
            environment=settings.ENVIRONMENT,
        )
    )


api_router.include_router(auth.router)
api_router.include_router(mobile_auth.router)
api_router.include_router(organizations.router)
api_router.include_router(invitations.router)
api_router.include_router(customers.router)
api_router.include_router(collections.router)
api_router.include_router(products.router)
api_router.include_router(sales.router)
api_router.include_router(payments.router)
api_router.include_router(expenses.router)
api_router.include_router(tasks.router)
api_router.include_router(inventory.router)
api_router.include_router(suppliers.router)
api_router.include_router(purchases.router)
api_router.include_router(purchases.payments_router)
api_router.include_router(dashboard.router)
api_router.include_router(reports.router)
api_router.include_router(messaging.router)
api_router.include_router(webhooks.router)
api_router.include_router(billing.router)
api_router.include_router(admin.router)
api_router.include_router(public.router)
api_router.include_router(assistant.router)
api_router.include_router(imports.router)
