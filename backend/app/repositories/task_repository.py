import uuid
from datetime import date, datetime, timedelta
from typing import Any, NamedTuple

from sqlalchemy import ColumnElement, case, func, select, update

from app.models.task import OPEN_STATUSES, Task, TaskPriority, TaskStatus
from app.repositories.base import TenantRepository, escape_like
from app.schemas.task import TaskListParams

_PRIORITY_RANK = case(
    (Task.priority == TaskPriority.HIGH, 0),
    (Task.priority == TaskPriority.MEDIUM, 1),
    else_=2,
)
_SORTS: dict[str, tuple[ColumnElement[Any], ...]] = {
    # Soonest due first; tasks without a due date last.
    "due_date": (Task.due_date.asc().nulls_last(), _PRIORITY_RANK, Task.created_at.asc()),
    "-created_at": (Task.created_at.desc(),),
    "priority": (_PRIORITY_RANK, Task.due_date.asc().nulls_last(), Task.created_at.asc()),
}


class ClaimedReminder(NamedTuple):
    task_id: uuid.UUID
    title: str
    recipient_id: uuid.UUID | None
    due_date: date | None


class TaskRepository(TenantRepository[Task]):
    model = Task

    def search(
        self, params: TaskListParams, *, user_id: uuid.UUID, today: date
    ) -> tuple[list[Task], int]:
        stmt = self.scoped()
        if params.status == "open":
            stmt = stmt.where(Task.status.in_(OPEN_STATUSES))
        elif params.status == "done":
            stmt = stmt.where(Task.status == TaskStatus.DONE)

        if params.assignee == "me":
            stmt = stmt.where(Task.assignee_id == user_id)
        elif params.assignee == "unassigned":
            stmt = stmt.where(Task.assignee_id.is_(None))
        elif isinstance(params.assignee, uuid.UUID):
            stmt = stmt.where(Task.assignee_id == params.assignee)

        if params.priority:
            stmt = stmt.where(Task.priority == params.priority)
        if params.customer_id:
            stmt = stmt.where(Task.customer_id == params.customer_id)

        if params.due == "overdue":
            stmt = stmt.where(Task.due_date < today, Task.status.in_(OPEN_STATUSES))
        elif params.due == "today":
            stmt = stmt.where(Task.due_date == today)
        elif params.due == "week":
            stmt = stmt.where(Task.due_date.between(today, today + timedelta(days=6)))
        elif params.due == "none":
            stmt = stmt.where(Task.due_date.is_(None))

        if params.q:
            stmt = stmt.where(Task.title.ilike(f"%{escape_like(params.q)}%", escape="\\"))

        stmt = stmt.order_by(*_SORTS[params.sort])
        return self.paginate(stmt, page=params.page, page_size=params.page_size)

    def summary(self, *, user_id: uuid.UUID, today: date) -> dict[str, int]:
        is_open = Task.status.in_(OPEN_STATUSES)
        overdue = is_open & (Task.due_date < today)
        due_today = is_open & (Task.due_date == today)
        mine = Task.assignee_id == user_id
        row = self.db.execute(
            select(
                func.count().filter(is_open),
                func.count().filter(overdue),
                func.count().filter(due_today),
                func.count().filter(is_open & mine),
                func.count().filter(overdue & mine),
                func.count().filter(due_today & mine),
            ).where(Task.organization_id == self.organization_id)
        ).one()
        keys = ("open", "overdue", "due_today", "mine_open", "mine_overdue", "mine_due_today")
        return dict(zip(keys, (int(v) for v in row), strict=True))

    def claim_due_reminders(self, now: datetime) -> list[ClaimedReminder]:
        """Atomically marks due reminders as sent and returns them. A single UPDATE ...
        WHERE reminded_at IS NULL ... RETURNING means two concurrent callers can never both
        claim the same reminder (PostgreSQL re-checks the condition on the locked row)."""
        rows = self.db.execute(
            update(Task)
            .where(
                Task.organization_id == self.organization_id,
                Task.remind_at.is_not(None),
                Task.remind_at <= now,
                Task.reminded_at.is_(None),
                Task.status.in_(OPEN_STATUSES),
            )
            .values(reminded_at=now)
            .returning(
                Task.id,
                Task.title,
                func.coalesce(Task.assignee_id, Task.created_by_id),
                Task.due_date,
            )
            .execution_options(synchronize_session=False)
        ).all()
        return [ClaimedReminder(*row) for row in rows]
