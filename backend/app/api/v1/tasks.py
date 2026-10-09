import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.dependencies import CurrentTenant, DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.common import ApiResponse, PaginatedResponse
from app.schemas.notification import NotificationListParams, NotificationOut, UnreadCount
from app.schemas.task import TaskCreate, TaskListParams, TaskOut, TaskSummary, TaskUpdate
from app.services.context import TenantContext
from app.services.notification_service import NotificationService
from app.services.task_service import TaskService

router = APIRouter()

# Fine-grained rules (edit own/assigned, delete own) are enforced in TaskService.
CanUseTasks = Annotated[TenantContext, Depends(require_permission(Permission.TASKS_USE))]


# ---- tasks ---------------------------------------------------------------------------------


@router.get("/tasks", response_model=PaginatedResponse[TaskOut], tags=["tasks"])
def list_tasks(
    params: Annotated[TaskListParams, Query()], ctx: CanUseTasks, db: DbSession
) -> PaginatedResponse[TaskOut]:
    return TaskService(db, ctx).search(params)


@router.get("/tasks/summary", response_model=ApiResponse[TaskSummary], tags=["tasks"])
def task_summary(ctx: CanUseTasks, db: DbSession) -> ApiResponse[TaskSummary]:
    """Counts for the dashboard: open / overdue / due today, for the business and for me."""
    return ApiResponse(data=TaskService(db, ctx).summary())


@router.post(
    "/tasks",
    status_code=status.HTTP_201_CREATED,
    response_model=ApiResponse[TaskOut],
    tags=["tasks"],
)
def create_task(data: TaskCreate, ctx: CanUseTasks, db: DbSession) -> ApiResponse[TaskOut]:
    service = TaskService(db, ctx)
    return ApiResponse(data=service.view(service.create(data)), message="Task added")


@router.get("/tasks/{task_id}", response_model=ApiResponse[TaskOut], tags=["tasks"])
def get_task(task_id: uuid.UUID, ctx: CanUseTasks, db: DbSession) -> ApiResponse[TaskOut]:
    service = TaskService(db, ctx)
    return ApiResponse(data=service.view(service.get(task_id)))


@router.patch("/tasks/{task_id}", response_model=ApiResponse[TaskOut], tags=["tasks"])
def update_task(
    task_id: uuid.UUID, data: TaskUpdate, ctx: CanUseTasks, db: DbSession
) -> ApiResponse[TaskOut]:
    service = TaskService(db, ctx)
    return ApiResponse(data=service.view(service.update(task_id, data)), message="Task updated")


@router.delete("/tasks/{task_id}", response_model=ApiResponse[None], tags=["tasks"])
def delete_task(task_id: uuid.UUID, ctx: CanUseTasks, db: DbSession) -> ApiResponse[None]:
    TaskService(db, ctx).delete(task_id)
    return ApiResponse(data=None, message="Task deleted")


# ---- notifications (for the signed-in user, in the current business) ------------------------


@router.get(
    "/notifications", response_model=PaginatedResponse[NotificationOut], tags=["notifications"]
)
def list_notifications(
    params: Annotated[NotificationListParams, Query()], ctx: CurrentTenant, db: DbSession
) -> PaginatedResponse[NotificationOut]:
    return NotificationService(db, ctx).list(params)


@router.get(
    "/notifications/unread-count", response_model=ApiResponse[UnreadCount], tags=["notifications"]
)
def unread_count(ctx: CurrentTenant, db: DbSession) -> ApiResponse[UnreadCount]:
    """Polled by the app's bell; also delivers any task reminders that have come due."""
    return ApiResponse(data=UnreadCount(count=NotificationService(db, ctx).unread_count()))


@router.post(
    "/notifications/{notification_id}/read",
    response_model=ApiResponse[NotificationOut],
    tags=["notifications"],
)
def mark_read(
    notification_id: uuid.UUID, ctx: CurrentTenant, db: DbSession
) -> ApiResponse[NotificationOut]:
    notification = NotificationService(db, ctx).mark_read(notification_id)
    return ApiResponse(data=NotificationOut.model_validate(notification))


@router.post("/notifications/read-all", response_model=ApiResponse[None], tags=["notifications"])
def mark_all_read(ctx: CurrentTenant, db: DbSession) -> ApiResponse[None]:
    NotificationService(db, ctx).mark_all_read()
    return ApiResponse(data=None, message="All caught up")
