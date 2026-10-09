import uuid
from typing import Any

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.models.activity_log import ActivityLog
from app.models.user import User


class ActivityLogRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def add(
        self,
        *,
        action: str,
        organization_id: uuid.UUID | None = None,
        user_id: uuid.UUID | None = None,
        entity_type: str | None = None,
        entity_id: uuid.UUID | None = None,
        details: dict[str, Any] | None = None,
        ip_address: str | None = None,
    ) -> ActivityLog:
        entry = ActivityLog(
            action=action,
            organization_id=organization_id,
            user_id=user_id,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
            ip_address=ip_address,
        )
        self.db.add(entry)
        self.db.flush()
        return entry

    def list_for_organization(
        self, organization_id: uuid.UUID, limit: int = 50
    ) -> list[tuple[ActivityLog, str | None]]:
        """Newest first, with the acting user's name (None if the user was deleted)."""
        return self._with_actor(
            select(ActivityLog).where(ActivityLog.organization_id == organization_id), limit
        )

    def list_for_entity(
        self, organization_id: uuid.UUID, entity_type: str, entity_id: uuid.UUID, limit: int = 50
    ) -> list[tuple[ActivityLog, str | None]]:
        return self._with_actor(
            select(ActivityLog).where(
                ActivityLog.organization_id == organization_id,
                ActivityLog.entity_type == entity_type,
                ActivityLog.entity_id == entity_id,
            ),
            limit,
        )

    def _with_actor(
        self, stmt: Select[ActivityLog], limit: int
    ) -> list[tuple[ActivityLog, str | None]]:
        rows = self.db.execute(
            stmt.add_columns(User.full_name)
            .outerjoin(User, User.id == ActivityLog.user_id)
            .order_by(ActivityLog.created_at.desc(), ActivityLog.id)
            .limit(limit)
        )
        return [(entry, name) for entry, name in rows]
