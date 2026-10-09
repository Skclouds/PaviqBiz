"""Base class for repositories of business-owned tables.

A TenantRepository is bound to ONE organization when it's created (from the verified
TenantContext), and every query it builds starts from `self.scoped(...)`. There is no method that
can read or write another organization's rows, so "forgot the WHERE organization_id" can't happen.
"""

import uuid
from typing import Any, ClassVar

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session


class TenantRepository[ModelT]:
    model: ClassVar[type[Any]]

    def __init__(self, db: Session, organization_id: uuid.UUID) -> None:
        self.db = db
        self.organization_id = organization_id

    def scoped(self) -> Select[ModelT]:
        return select(self.model).where(self.model.organization_id == self.organization_id)

    def get(self, entity_id: uuid.UUID) -> ModelT | None:
        """Returns None for ids that don't exist *or* belong to another organization."""
        return self.db.scalar(self.scoped().where(self.model.id == entity_id))

    def add(self, **fields: Any) -> ModelT:
        entity: ModelT = self.model(organization_id=self.organization_id, **fields)
        self.db.add(entity)
        self.db.flush()
        return entity

    def paginate(
        self, stmt: Select[ModelT], *, page: int, page_size: int
    ) -> tuple[list[ModelT], int]:
        total = self.db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
        items = self.db.scalars(stmt.offset((page - 1) * page_size).limit(page_size))
        return list(items), total or 0


def escape_like(value: str) -> str:
    """Escapes LIKE wildcards so user input is matched literally (use with escape='\\\\')."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
