"""Audit trail: writes an activity_logs row and a structured log line for important actions."""

import logging
import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models.activity_log import ActivityLog
from app.repositories.activity_log_repository import ActivityLogRepository
from app.schemas.organization import ActivityOut

logger = logging.getLogger("app.activity")


def record_activity(
    db: Session,
    action: str,
    *,
    organization_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
    entity_type: str | None = None,
    entity_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> None:
    """`details` must never contain passwords, tokens or other secrets. The caller commits."""
    ActivityLogRepository(db).add(
        action=action,
        organization_id=organization_id,
        user_id=user_id,
        entity_type=entity_type,
        entity_id=entity_id,
        details=details,
        ip_address=ip_address,
    )
    logger.info(
        action,
        extra={
            "organization_id": str(organization_id) if organization_id else None,
            "user_id": str(user_id) if user_id else None,
            "entity_type": entity_type,
            "entity_id": str(entity_id) if entity_id else None,
        },
    )


def activity_views(rows: list[tuple[ActivityLog, str | None]]) -> list[ActivityOut]:
    return [
        ActivityOut.model_validate(entry).model_copy(update={"actor_name": actor_name})
        for entry, actor_name in rows
    ]
