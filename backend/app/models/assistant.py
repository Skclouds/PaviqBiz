"""AI business assistant (Phase 20): conversations, answers and proposed actions.

Conversations are private to the person who asked. Only questions and final answers are kept
(not the raw tool data), plus which tools were used and for which period ("sources").
"""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import OrganizationScopedMixin, TimestampMixin, UUIDPrimaryKeyMixin, utc_now


class AssistantRole(StrEnum):
    USER = "USER"
    ASSISTANT = "ASSISTANT"


class ActionKind(StrEnum):
    CREATE_TASK = "CREATE_TASK"


class ActionStatus(StrEnum):
    PROPOSED = "PROPOSED"  # waiting for the person to confirm
    CONFIRMED = "CONFIRMED"  # done by the normal service, result stored
    CANCELLED = "CANCELLED"
    FAILED = "FAILED"  # confirmed, but the service refused (e.g. permission changed)


def _enum(kind: type[StrEnum]) -> Enum:
    return Enum(kind, native_enum=False, length=20, create_constraint=False)


class AssistantConversation(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    __tablename__ = "assistant_conversations"
    __table_args__ = (
        Index("ix_assistant_conversations_owner", "organization_id", "user_id", "updated_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))


class AssistantMessage(UUIDPrimaryKeyMixin, OrganizationScopedMixin, Base):
    __tablename__ = "assistant_messages"
    __table_args__ = (
        Index("ix_assistant_messages_conversation", "conversation_id", "created_at"),
        # Monthly question counts per business (plan limit).
        Index("ix_assistant_messages_org_role_created", "organization_id", "role", "created_at"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("assistant_conversations.id", ondelete="CASCADE")
    )
    role: Mapped[AssistantRole] = mapped_column(_enum(AssistantRole))
    content: Mapped[str] = mapped_column(Text)
    # [{"tool": "business_overview", "label": "Business overview", "period": "1–9 Oct 2026"}]
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, server_default=func.now(), nullable=False
    )


class AssistantAction(UUIDPrimaryKeyMixin, TimestampMixin, OrganizationScopedMixin, Base):
    """Something the assistant prepared that only happens when the person confirms it."""

    __tablename__ = "assistant_actions"
    __table_args__ = (Index("ix_assistant_actions_conversation", "conversation_id"),)

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("assistant_conversations.id", ondelete="CASCADE")
    )
    message_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("assistant_messages.id", ondelete="CASCADE")
    )
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[ActionKind] = mapped_column(_enum(ActionKind))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)  # validated input for the service
    summary: Mapped[str] = mapped_column(String(300))  # what will happen, in plain words
    status: Mapped[ActionStatus] = mapped_column(_enum(ActionStatus))
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(String(300))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
