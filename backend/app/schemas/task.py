import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from app.models.task import TaskPriority, TaskStatus
from app.schemas.validators import blank_to_none

TITLE_MESSAGE = "Please enter what needs doing"


def _clean_title(value: str) -> str:
    value = " ".join(value.split())
    if not value:
        raise ValueError(TITLE_MESSAGE)
    return value


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    priority: TaskPriority = TaskPriority.MEDIUM
    status: TaskStatus = TaskStatus.TODO
    due_date: date | None = None
    assignee_id: uuid.UUID | None = None
    customer_id: uuid.UUID | None = None
    # Must include a timezone (e.g. "2026-10-09T10:00:00+05:30").
    remind_at: AwareDatetime | None = None

    _blank = field_validator("description", mode="before")(blank_to_none)
    _title = field_validator("title")(_clean_title)


class TaskUpdate(BaseModel):
    """PATCH. Sending null clears description, due_date, assignee, customer or reminder;
    null for title, status or priority means "unchanged"."""

    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    priority: TaskPriority | None = None
    status: TaskStatus | None = None
    due_date: date | None = None
    assignee_id: uuid.UUID | None = None
    customer_id: uuid.UUID | None = None
    remind_at: AwareDatetime | None = None

    _blank = field_validator("description", mode="before")(blank_to_none)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str | None) -> str | None:
        return None if value is None else _clean_title(value)


class TaskPersonOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str


class TaskCustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    description: str | None
    status: TaskStatus
    priority: TaskPriority
    due_date: date | None
    is_overdue: bool = False
    assignee: TaskPersonOut | None
    customer: TaskCustomerOut | None
    remind_at: datetime | None
    reminded_at: datetime | None
    completed_at: datetime | None
    created_by: TaskPersonOut | None
    created_at: datetime
    updated_at: datetime
    # What the requesting user may do with this task (UI hints; the API enforces it anyway).
    can_edit: bool = False
    can_delete: bool = False


class TaskListParams(BaseModel):
    q: str | None = Field(default=None, max_length=100, description="Search in title")
    status: Literal["open", "done", "all"] = "open"
    assignee: Literal["me", "unassigned"] | uuid.UUID | None = None
    priority: TaskPriority | None = None
    due: Literal["overdue", "today", "week", "none"] | None = None
    customer_id: uuid.UUID | None = None
    sort: Literal["due_date", "-created_at", "priority"] = "due_date"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=50, ge=1, le=100)

    _blank = field_validator("q", mode="before")(blank_to_none)


class TaskSummary(BaseModel):
    open: int
    overdue: int
    due_today: int
    mine_open: int
    mine_overdue: int
    mine_due_today: int
