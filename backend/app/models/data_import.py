"""Spreadsheet imports (Phase 21): one row per uploaded file.

The parsed, validated rows are kept only while the person reviews the preview (and are cleared
by the daily cleanup after 7 days); the summary (who, when, which file, how many) stays as
import history.
"""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin


class ImportKind(StrEnum):
    CUSTOMERS = "CUSTOMERS"
    PRODUCTS = "PRODUCTS"


class ImportStatus(StrEnum):
    PREVIEWED = "PREVIEWED"  # checked, waiting for the person to confirm
    COMMITTED = "COMMITTED"  # valid rows created


def _enum(kind: type[StrEnum]) -> Enum:
    return Enum(kind, native_enum=False, length=20, create_constraint=False)


class ImportBatch(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    __tablename__ = "import_batches"
    __table_args__ = (
        Index("ix_import_batches_org_created", "organization_id", "created_at"),
        Index("ix_import_batches_org_hash", "organization_id", "kind", "file_sha256"),
    )

    kind: Mapped[ImportKind] = mapped_column(_enum(ImportKind))
    status: Mapped[ImportStatus] = mapped_column(_enum(ImportStatus))
    filename: Mapped[str] = mapped_column(String(200))
    file_sha256: Mapped[str] = mapped_column(String(64))
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    total_rows: Mapped[int] = mapped_column(Integer)
    ready_rows: Mapped[int] = mapped_column(Integer)
    duplicate_rows: Mapped[int] = mapped_column(Integer)
    error_rows: Mapped[int] = mapped_column(Integer)
    created_count: Mapped[int | None] = mapped_column(Integer)  # after commit
    # [{"row": 3, "status": "ready"|"duplicate"|"error", "data": {...}, "errors": [...]}]
    rows: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
    columns: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)  # header → field
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
