"""Tasks: a shared to-do list for the business, with assignment and reminders."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.exceptions import FieldValidationError, NotFoundError, PermissionDeniedError
from app.core.permissions import Permission
from app.models.notification import NotificationKind
from app.models.task import Task, TaskStatus
from app.repositories.customer_repository import CustomerRepository
from app.repositories.organization_repository import MembershipRepository
from app.repositories.task_repository import TaskRepository
from app.schemas.common import PaginatedResponse, PaginationMeta
from app.schemas.task import TaskCreate, TaskListParams, TaskOut, TaskSummary, TaskUpdate
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.services.notification_service import notify, task_link
from app.utils.dates import format_date_short
from app.utils.money import business_today

_REQUIRED = {"title", "status", "priority"}  # null in a PATCH = unchanged
# A reminder set a moment ago in the past (slow typing, clock skew) is still accepted.
_REMINDER_GRACE = timedelta(minutes=5)


class TaskService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx
        self.tasks = TaskRepository(db, ctx.organization.id)

    # ---- rules --------------------------------------------------------------------------

    def can_edit(self, task: Task) -> bool:
        """Owners: any task. Staff: tasks they created or that are assigned to them."""
        user_id = self.ctx.user.id
        return (
            self.ctx.can(Permission.TASKS_MANAGE)
            or task.created_by_id == user_id
            or task.assignee_id == user_id
        )

    def can_delete(self, task: Task) -> bool:
        return self.ctx.can(Permission.TASKS_MANAGE) or task.created_by_id == self.ctx.user.id

    def view(self, task: Task) -> TaskOut:
        today = business_today()
        return TaskOut.model_validate(task).model_copy(
            update={
                "is_overdue": task.is_open and task.due_date is not None and task.due_date < today,
                "can_edit": self.can_edit(task),
                "can_delete": self.can_delete(task),
            }
        )

    # ---- queries ------------------------------------------------------------------------

    def search(self, params: TaskListParams) -> PaginatedResponse[TaskOut]:
        items, total = self.tasks.search(params, user_id=self.ctx.user.id, today=business_today())
        return PaginatedResponse(
            data=[self.view(t) for t in items],
            pagination=PaginationMeta.build(
                page=params.page, page_size=params.page_size, total=total
            ),
        )

    def summary(self) -> TaskSummary:
        return TaskSummary(**self.tasks.summary(user_id=self.ctx.user.id, today=business_today()))

    def get(self, task_id: uuid.UUID) -> Task:
        task = self.tasks.get(task_id)
        if task is None:
            raise NotFoundError("Task not found", code="TASK_NOT_FOUND")
        return task

    # ---- commands -----------------------------------------------------------------------

    def create(self, data: TaskCreate) -> Task:
        self._validate_refs(data.assignee_id, data.customer_id)
        if data.remind_at is not None:
            self._check_reminder(data.remind_at)
        task = self.tasks.add(
            **data.model_dump(),
            completed_at=datetime.now(UTC) if data.status == TaskStatus.DONE else None,
            created_by_id=self.ctx.user.id,
        )
        self.db.refresh(task)  # load assignee / customer / creator for the response
        if task.assignee_id and task.assignee_id != self.ctx.user.id:
            self._notify_assigned(task, task.assignee_id)
        self._record("task.created", task, {"title": task.title})
        self.db.commit()
        return task

    def update(self, task_id: uuid.UUID, data: TaskUpdate) -> Task:
        task = self.get(task_id)
        if not self.can_edit(task):
            raise PermissionDeniedError("You can only change tasks you created or that are yours.")

        changes = {
            key: value
            for key, value in data.model_dump(exclude_unset=True).items()
            if not (key in _REQUIRED and value is None) and getattr(task, key) != value
        }
        if not changes:
            return task
        self._validate_refs(changes.get("assignee_id"), changes.get("customer_id"))
        if changes.get("remind_at") is not None:
            self._check_reminder(changes["remind_at"])

        previous_status = task.status
        for key, value in changes.items():
            setattr(task, key, value)
        if "remind_at" in changes:
            task.reminded_at = None  # a new reminder time means it should fire again
        if "status" in changes:
            task.completed_at = datetime.now(UTC) if task.status == TaskStatus.DONE else None
        self.db.flush()
        self.db.refresh(task)

        if "assignee_id" in changes and task.assignee_id and task.assignee_id != self.ctx.user.id:
            self._notify_assigned(task, task.assignee_id)
        if task.status == TaskStatus.DONE and previous_status != TaskStatus.DONE:
            action = "task.completed"
        elif previous_status == TaskStatus.DONE and task.is_open:
            action = "task.reopened"
        else:
            action = "task.updated"
        self._record(action, task, {"title": task.title, "fields": sorted(changes)})
        self.db.commit()
        return task

    def delete(self, task_id: uuid.UUID) -> None:
        task = self.get(task_id)
        if not self.can_delete(task):
            raise PermissionDeniedError(
                "Only the person who created a task, or an owner, can delete it."
            )
        self._record("task.deleted", task, {"title": task.title})
        self.db.delete(task)
        self.db.commit()

    # ---- helpers ------------------------------------------------------------------------

    def _validate_refs(self, assignee_id: uuid.UUID | None, customer_id: uuid.UUID | None) -> None:
        errors: list[tuple[str, str]] = []
        if assignee_id and not MembershipRepository(self.db).get_membership(
            organization_id=self.ctx.organization.id, user_id=assignee_id
        ):
            errors.append(("assignee_id", "Not a member of this business"))
        if (
            customer_id
            and CustomerRepository(self.db, self.ctx.organization.id).get(customer_id) is None
        ):
            errors.append(("customer_id", "Customer not found"))
        if errors:
            raise FieldValidationError(errors)

    def _check_reminder(self, remind_at: datetime) -> None:
        if remind_at < datetime.now(UTC) - _REMINDER_GRACE:
            raise FieldValidationError([("remind_at", "Choose a time in the future")])

    def _notify_assigned(self, task: Task, assignee_id: uuid.UUID) -> None:
        due = f"Due {format_date_short(task.due_date)}" if task.due_date else None
        notify(
            self.db,
            organization_id=self.ctx.organization.id,
            user_id=assignee_id,
            kind=NotificationKind.TASK_ASSIGNED,
            title=f"{self.ctx.user.full_name} assigned you: {task.title}",
            body=due,
            link=task_link(task.id),
            entity_type="task",
            entity_id=task.id,
        )

    def _record(self, action: str, task: Task, details: dict[str, object]) -> None:
        record_activity(
            self.db,
            action,
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="task",
            entity_id=task.id,
            details=details,
            ip_address=self.ctx.client.ip_address,
        )
