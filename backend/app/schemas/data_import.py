"""Spreadsheet import (Phase 21): upload, preview and result."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.imports.spreadsheet import MAX_BYTES
from app.models.data_import import ImportKind, ImportStatus

RowStatus = Literal["ready", "duplicate", "error"]


class ImportUploadIn(BaseModel):
    """The file is sent as base64 in JSON, so no multipart parser is needed."""

    filename: str = Field(min_length=1, max_length=200)
    # base64 is 4/3 the size of the file; a little slack for padding.
    content_base64: str = Field(min_length=1, max_length=(MAX_BYTES * 4) // 3 + 8)

    @field_validator("filename")
    @classmethod
    def _plain_name(cls, value: str) -> str:
        # Keep only the name (some browsers send a path); never used as a path on the server.
        return value.replace("\\", "/").rsplit("/", 1)[-1].strip() or "upload"


class RowError(BaseModel):
    field: str
    message: str


class ImportRowOut(BaseModel):
    row: int  # row number in the spreadsheet, as the person sees it
    status: RowStatus
    values: dict[str, str]  # field → text from the file
    errors: list[RowError]
    note: str | None  # why it's a duplicate


class ImportColumnOut(BaseModel):
    header: str
    field: str | None  # None: this column isn't imported


class ImportPreviewOut(BaseModel):
    id: uuid.UUID
    kind: ImportKind
    status: ImportStatus
    filename: str
    total_rows: int
    ready_rows: int
    duplicate_rows: int
    error_rows: int
    columns: list[ImportColumnOut]
    previously_imported_at: datetime | None  # the same file was imported before
    expires_at: datetime
    rows: list[ImportRowOut]


class ImportResultOut(BaseModel):
    id: uuid.UUID
    kind: ImportKind
    created_count: int
    skipped_duplicates: int
    skipped_errors: int
    committed_at: datetime | None


class ImportHistoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: ImportKind
    status: ImportStatus
    filename: str
    total_rows: int
    ready_rows: int
    duplicate_rows: int
    error_rows: int
    created_count: int | None
    created_at: datetime
    committed_at: datetime | None
