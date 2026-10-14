"""Customer and product import from Excel/CSV (Phase 21). See docs/IMPORT.md.

Permission depends on what is imported (customers:create or products:manage), so the service
checks it once it knows the kind; every route still requires a signed-in member of the business.
"""

import uuid
from typing import Literal

from fastapi import APIRouter, Query, Response, status

from app.api.dependencies import CurrentTenant, DbSession
from app.models.data_import import ImportKind
from app.schemas.common import ApiResponse
from app.schemas.data_import import (
    ImportHistoryOut,
    ImportPreviewOut,
    ImportResultOut,
    ImportUploadIn,
)
from app.services.import_service import ImportService

router = APIRouter(prefix="/imports", tags=["imports"])

KindPath = Literal["customers", "products"]


def _kind(value: str) -> ImportKind:
    return ImportKind(value.upper())


@router.get("/{kind}/template.csv")
def download_template(kind: KindPath, ctx: CurrentTenant, db: DbSession) -> Response:
    import_kind = _kind(kind)
    ImportService(db, ctx).require_access(import_kind)
    return Response(
        content=ImportService.template(import_kind),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="paviqbiz-{kind}-template.csv"'},
    )


@router.post(
    "/{kind}/preview",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[ImportPreviewOut],
)
def preview_import(
    kind: KindPath, data: ImportUploadIn, ctx: CurrentTenant, db: DbSession
) -> ApiResponse[ImportPreviewOut]:
    """Checks the file. Nothing is added to the business yet."""
    return ApiResponse(data=ImportService(db, ctx).preview(_kind(kind), data))


@router.get("", response_model=ApiResponse[list[ImportHistoryOut]])
def import_history(
    ctx: CurrentTenant,
    db: DbSession,
    kind: KindPath | None = Query(default=None),
) -> ApiResponse[list[ImportHistoryOut]]:
    return ApiResponse(data=ImportService(db, ctx).history(_kind(kind) if kind else None))


@router.get("/{batch_id}", response_model=ApiResponse[ImportPreviewOut])
def get_import(
    batch_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> ApiResponse[ImportPreviewOut]:
    return ApiResponse(data=ImportService(db, ctx).get_preview(batch_id))


@router.post("/{batch_id}/commit", response_model=ApiResponse[ImportResultOut])
def commit_import(
    batch_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> ApiResponse[ImportResultOut]:
    """Adds the ready rows, all in one go. Safe to repeat: a finished import isn't run twice."""
    result = ImportService(db, ctx).commit(batch_id)
    return ApiResponse(data=result, message=f"{result.created_count} added")
