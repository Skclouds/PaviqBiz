"""AI business assistant (Phase 20). Conversations are private to the person who asks."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status

from app.api.dependencies import DbSession, require_permission
from app.core.permissions import Permission
from app.schemas.assistant import (
    ActionOut,
    AskIn,
    AskOut,
    AssistantStatusOut,
    ConversationDetailOut,
    ConversationOut,
)
from app.schemas.common import ApiResponse
from app.services.assistant_service import AssistantService
from app.services.context import TenantContext

router = APIRouter(prefix="/assistant", tags=["assistant"])

# The plan check (AI_ASSISTANT feature, monthly limit) happens when asking, so the screen can
# explain the situation instead of failing to load.
CanUse = Annotated[TenantContext, Depends(require_permission(Permission.ASSISTANT_USE))]


@router.get("/status", response_model=ApiResponse[AssistantStatusOut])
def assistant_status(ctx: CanUse, db: DbSession) -> ApiResponse[AssistantStatusOut]:
    return ApiResponse(data=AssistantService(db, ctx).status())


@router.post("/ask", response_model=ApiResponse[AskOut])
def ask(data: AskIn, ctx: CanUse, db: DbSession) -> ApiResponse[AskOut]:
    """Answers from the business's own records via permission-checked tools. Actions come back
    as suggestions to confirm; nothing is changed by asking."""
    return ApiResponse(data=AssistantService(db, ctx).ask(data))


@router.get("/conversations", response_model=ApiResponse[list[ConversationOut]])
def conversations(ctx: CanUse, db: DbSession) -> ApiResponse[list[ConversationOut]]:
    return ApiResponse(data=AssistantService(db, ctx).list_conversations())


@router.get("/conversations/{conversation_id}", response_model=ApiResponse[ConversationDetailOut])
def conversation(
    conversation_id: uuid.UUID, ctx: CanUse, db: DbSession
) -> ApiResponse[ConversationDetailOut]:
    return ApiResponse(data=AssistantService(db, ctx).conversation(conversation_id))


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(conversation_id: uuid.UUID, ctx: CanUse, db: DbSession) -> Response:
    AssistantService(db, ctx).delete_conversation(conversation_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/actions/{action_id}/confirm", response_model=ApiResponse[ActionOut])
def confirm_action(action_id: uuid.UUID, ctx: CanUse, db: DbSession) -> ApiResponse[ActionOut]:
    action = AssistantService(db, ctx).confirm(action_id)
    message = "Task created." if action.status == "CONFIRMED" else None
    return ApiResponse(data=action, message=message)


@router.post("/actions/{action_id}/cancel", response_model=ApiResponse[ActionOut])
def cancel_action(action_id: uuid.UUID, ctx: CanUse, db: DbSession) -> ApiResponse[ActionOut]:
    return ApiResponse(data=AssistantService(db, ctx).cancel(action_id))
