from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.dependencies import DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.common import ApiResponse
from app.schemas.report import (
    DuesReportParams,
    ExpensesReportParams,
    PaymentsReportParams,
    PurchasesReportParams,
    RangeParams,
    ReportOut,
    SalesReportParams,
)
from app.services.context import TenantContext
from app.services.report_service import ReportService
from app.utils.csv_export import csv_filename, report_to_csv

router = APIRouter(prefix="/reports", tags=["reports"])

CanView = Annotated[TenantContext, Depends(require_permission(Permission.REPORTS_VIEW))]
Envelope = ApiResponse[ReportOut]


def _respond(report: ReportOut, fmt: str) -> Envelope | Response:
    """JSON envelope, or a CSV download for format=csv."""
    if fmt == "csv":
        return Response(
            content=report_to_csv(report),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{csv_filename(report)}"',
                "Cache-Control": "no-store",
            },
        )
    return Envelope(data=report)


@router.get("/summary", response_model=Envelope)
def summary_report(
    params: Annotated[RangeParams, Query()], ctx: CanView, db: DbSession
) -> Envelope | Response:
    """Sales, cash flow, GST and dues for a date range."""
    return _respond(ReportService(db, ctx).summary(params), params.format)


@router.get("/sales", response_model=Envelope)
def sales_report(
    params: Annotated[SalesReportParams, Query()], ctx: CanView, db: DbSession
) -> Envelope | Response:
    return _respond(ReportService(db, ctx).sales(params), params.format)


@router.get("/payments", response_model=Envelope)
def payments_report(
    params: Annotated[PaymentsReportParams, Query()], ctx: CanView, db: DbSession
) -> Envelope | Response:
    return _respond(ReportService(db, ctx).payments(params), params.format)


@router.get("/expenses", response_model=Envelope)
def expenses_report(
    params: Annotated[ExpensesReportParams, Query()], ctx: CanView, db: DbSession
) -> Envelope | Response:
    return _respond(ReportService(db, ctx).expenses(params), params.format)


@router.get("/dues", response_model=Envelope)
def dues_report(
    params: Annotated[DuesReportParams, Query()], ctx: CanView, db: DbSession
) -> Envelope | Response:
    """Who owes what, split by how late it is (as of today)."""
    return _respond(ReportService(db, ctx).dues(), params.format)


@router.get("/purchases", response_model=Envelope)
def purchases_report(
    params: Annotated[PurchasesReportParams, Query()], ctx: CanView, db: DbSession
) -> Envelope | Response:
    """Purchase bills and input GST (also needs purchases:view)."""
    return _respond(ReportService(db, ctx).purchases(params), params.format)


@router.get("/payables", response_model=Envelope)
def payables_report(
    params: Annotated[DuesReportParams, Query()], ctx: CanView, db: DbSession
) -> Envelope | Response:
    """What the business owes each supplier, split by how late it is (as of today)."""
    return _respond(ReportService(db, ctx).payables(), params.format)
