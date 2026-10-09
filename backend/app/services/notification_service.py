"""In-app notifications and task-reminder dispatch.

Reminder dispatch: the worker (Phase 16) claims due reminders in every business each minute,
turns them into notifications and queues a reminder email. Checking notifications in the app
also claims that business's due reminders, so they still appear promptly if the worker is down.
Claiming is atomic, so a reminder fires exactly once whichever path gets there first.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.jobs.queue import enqueue
from app.models.notification import Notification, NotificationKind
from app.models.task import OPEN_STATUSES, Task
from app.repositories.notification_repository import NotificationRepository
from app.repositories.task_repository import TaskRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.notification import NotificationListParams, NotificationOut
from app.services.account_service import EMAIL_RETRY_ATTEMPTS
from app.services.context import TenantContext
from app.utils.dates import format_date_short


def task_link(task_id: uuid.UUID) -> str:
    return f"/tasks?task={task_id}"


def notify(
    db: Session,
    *,
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    kind: NotificationKind,
    title: str,
    body: str | None = None,
    link: str | None = None,
    entity_type: str | None = None,
    entity_id: uuid.UUID | None = None,
) -> Notification:
    """Creates a notification (caller commits). The one place notifications are created."""
    notification = Notification(
        organization_id=organization_id,
        user_id=user_id,
        kind=kind,
        title=title[:200],
        body=body[:500] if body else None,
        link=link,
        entity_type=entity_type,
        entity_id=entity_id,
    )
    db.add(notification)
    return notification


def dispatch_due_reminders(db: Session, organization_id: uuid.UUID, now: datetime) -> int:
    """Turns due task reminders into notifications. Safe to call concurrently. Caller commits."""
    claimed = TaskRepository(db, organization_id).claim_due_reminders(now)
    for reminder in claimed:
        if reminder.recipient_id is None:  # creator and assignee both gone
            continue
        due = f"Due {format_date_short(reminder.due_date)}" if reminder.due_date else None
        notify(
            db,
            organization_id=organization_id,
            user_id=reminder.recipient_id,
            kind=NotificationKind.TASK_REMINDER,
            title=f"Reminder: {reminder.title}",
            body=due,
            link=task_link(reminder.task_id),
            entity_type="task",
            entity_id=reminder.task_id,
        )
        # And by email, so it reaches them even when PaviqBiz isn't open (sent by the worker).
        enqueue(
            db,
            "email.task_reminder",
            {
                "task_id": str(reminder.task_id),
                "organization_id": str(organization_id),
                "user_id": str(reminder.recipient_id),
            },
            dedupe_key=f"email.task_reminder:{reminder.task_id}",
            max_attempts=EMAIL_RETRY_ATTEMPTS,
        )
    return len(claimed)


def dispatch_all_due_reminders(db: Session, now: datetime) -> int:
    """The worker's minute-by-minute job: due reminders in every business. Commits per business."""
    organization_ids = db.scalars(
        select(Task.organization_id)
        .where(
            Task.remind_at.is_not(None),
            Task.remind_at <= now,
            Task.reminded_at.is_(None),
            Task.status.in_(OPEN_STATUSES),
        )
        .distinct()
    ).all()
    sent = 0
    for organization_id in organization_ids:
        sent += dispatch_due_reminders(db, organization_id, now)
        db.commit()
    return sent


class NotificationService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.notifications = NotificationRepository(db, ctx.organization.id)

    def _dispatch(self) -> None:
        if dispatch_due_reminders(self.db, self.ctx.organization.id, datetime.now(UTC)):
            self.db.commit()

    def list(self, params: NotificationListParams) -> PaginatedResponse[NotificationOut]:
        self._dispatch()
        items, total = self.notifications.list_for_user(
            self.ctx.user.id,
            unread_only=params.unread_only,
            page=params.page,
            page_size=params.page_size,
        )
        return PaginatedResponse(
            data=[NotificationOut.model_validate(n) for n in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def unread_count(self) -> int:
        self._dispatch()
        return self.notifications.unread_count(self.ctx.user.id)

    def mark_read(self, notification_id: uuid.UUID) -> Notification:
        notification = self.notifications.get_for_user(self.ctx.user.id, notification_id)
        if notification is None:  # someone else's, or another business's
            raise NotFoundError("Notification not found", code="NOTIFICATION_NOT_FOUND")
        if notification.read_at is None:
            notification.read_at = datetime.now(UTC)
            self.db.commit()
        return notification

    def mark_all_read(self) -> None:
        self.notifications.mark_all_read(self.ctx.user.id)
        self.db.commit()
