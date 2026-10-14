"""AI business assistant (Phase 20)."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.assistant import ActionKind, ActionStatus, AssistantRole


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    conversation_id: uuid.UUID | None = None  # None = start a new conversation

    @field_validator("question")
    @classmethod
    def _clean(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Type a question first")
        return value


class SourceOut(BaseModel):
    tool: str
    label: str
    period: str | None = None


class ActionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: ActionKind
    summary: str
    status: ActionStatus
    result: dict[str, Any] | None
    error: str | None
    created_at: datetime
    decided_at: datetime | None


class MessageOut(BaseModel):
    id: uuid.UUID
    role: AssistantRole
    content: str
    sources: list[SourceOut]
    actions: list[ActionOut]
    created_at: datetime


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    created_at: datetime
    updated_at: datetime


class ConversationDetailOut(ConversationOut):
    messages: list[MessageOut]


class AskOut(BaseModel):
    conversation: ConversationOut
    question: MessageOut
    answer: MessageOut


class AssistantStatusOut(BaseModel):
    """Whether this person can use the assistant right now, and if not, why (for the screen)."""

    available: bool
    reason: Literal["ok", "not_configured", "not_in_plan", "limit_reached"]
    questions_used: int  # answers this month, whole business
    questions_limit: int | None  # None = no monthly limit
    areas: list[str]  # what this person's role lets the assistant look at
