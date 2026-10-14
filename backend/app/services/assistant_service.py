"""AI business assistant (Phase 20).

Flow for one question:
    question → model (system rules + recent conversation + the tools this person may use)
    → tool calls: validated input → permission check → existing PaviqBiz service → result
    → model writes the answer from those results → answer saved with its sources.
Actions (creating a task) are only proposed; they run when the person confirms them, through
the normal service and permission checks.

If the model can't be reached nothing is saved and the person gets a clear message; nothing
else in PaviqBiz depends on the assistant.
"""

import json
import logging
import time
import uuid
from datetime import timedelta
from typing import Any, Literal

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.assistant.prompts import system_prompt
from app.assistant.provider import AssistantModel, AssistantUnavailableError, get_model
from app.assistant.tools import TOOLS, ProposedAction, allowed_tools
from app.billing.entitlements import (
    UPGRADE_HINT,
    PlanLimitError,
    get_subscription,
    has_feature,
    month_start_utc,
)
from app.billing.plans import Feature, Limit
from app.core.config import get_settings
from app.core.exceptions import (
    AppError,
    ConflictError,
    NotFoundError,
    PermissionDeniedError,
    TooManyRequestsError,
)
from app.core.permissions import Permission
from app.core.rate_limit import SlidingWindowLimiter
from app.models.assistant import (
    ActionKind,
    ActionStatus,
    AssistantAction,
    AssistantConversation,
    AssistantMessage,
    AssistantRole,
)
from app.models.base import utc_now
from app.schemas.assistant import (
    ActionOut,
    AskIn,
    AskOut,
    AssistantStatusOut,
    ConversationDetailOut,
    ConversationOut,
    MessageOut,
    SourceOut,
)
from app.schemas.task import TaskCreate
from app.services.activity_service import record_activity
from app.services.context import TenantContext
from app.services.notification_service import task_link
from app.services.task_service import TaskService

logger = logging.getLogger("app.assistant")

HISTORY_MESSAGES = 10  # earlier questions/answers sent for context (text only, no tool data)
ACTION_TTL = timedelta(hours=24)

assistant_limiter = SlidingWindowLimiter(get_settings().AI_QUESTIONS_PER_MINUTE, 60)


class AssistantUnavailable(AppError):
    status_code = 503
    code = "ASSISTANT_UNAVAILABLE"
    message = (
        "The assistant can't answer right now. Please try again in a few minutes. Your sales, "
        "payments and invoices are not affected."
    )


class AssistantNotConfigured(AppError):
    status_code = 503
    code = "ASSISTANT_NOT_CONFIGURED"
    message = "The assistant isn't switched on for PaviqBiz yet. Everything else works as usual."


def _model() -> AssistantModel | None:
    """Indirection so tests can swap in a scripted model."""
    return get_model()


class AssistantService:
    def __init__(self, db: Session, ctx: TenantContext) -> None:
        self.db = db
        self.ctx = ctx

    # ---- availability and limits ---------------------------------------------------------

    def _questions_used(self) -> int:
        return self.db.scalar(
            select(func.count())
            .select_from(AssistantMessage)
            .where(
                AssistantMessage.organization_id == self.ctx.organization.id,
                AssistantMessage.role == AssistantRole.ASSISTANT,
                AssistantMessage.created_at >= month_start_utc(),
            )
        ) or 0  # fmt: skip

    def status(self) -> AssistantStatusOut:
        subscription = get_subscription(self.db, self.ctx.organization.id)
        used = self._questions_used()
        limit = subscription.plan.max_ai_questions_per_month
        reason: Literal["ok", "not_configured", "not_in_plan", "limit_reached"] = "ok"
        if _model() is None:
            reason = "not_configured"
        elif not has_feature(subscription, Feature.AI_ASSISTANT):
            reason = "not_in_plan"
        elif limit is not None and used >= limit:
            reason = "limit_reached"
        return AssistantStatusOut(
            available=reason == "ok",
            reason=reason,
            questions_used=used,
            questions_limit=limit,
            areas=sorted({t.label for t in allowed_tools(self.ctx)}),
        )

    def _check_can_ask(self) -> AssistantModel:
        model = _model()
        if model is None:
            raise AssistantNotConfigured()
        subscription = get_subscription(self.db, self.ctx.organization.id)
        plan = subscription.plan
        if not has_feature(subscription, Feature.AI_ASSISTANT):
            raise PlanLimitError(
                f"The AI business assistant isn't included in the {plan.name} plan. {UPGRADE_HINT}",
                code="FEATURE_NOT_IN_PLAN",
                details={"feature": Feature.AI_ASSISTANT.value, "plan": plan.code},
            )
        limit = plan.max_ai_questions_per_month
        if limit is not None and self._questions_used() >= limit:
            raise PlanLimitError(
                f"Your business has used its {limit} assistant questions for this month on the "
                f"{plan.name} plan. The count starts again on the 1st. {UPGRADE_HINT}",
                details={"limit": Limit.AI_QUESTIONS_PER_MONTH.value, "allowed": limit},
            )
        key = str(self.ctx.user.id)
        if assistant_limiter.is_blocked(key):
            raise TooManyRequestsError("You're asking very quickly. Please wait a minute.")
        assistant_limiter.record_failure(key)  # counts every question, answered or not
        return model

    # ---- asking --------------------------------------------------------------------------

    def ask(self, data: AskIn) -> AskOut:
        model = self._check_can_ask()
        conversation = self._conversation(data.conversation_id) if data.conversation_id else None
        history = self._history(conversation) if conversation else []
        if conversation is None:
            conversation = AssistantConversation(
                organization_id=self.ctx.organization.id,
                user_id=self.ctx.user.id,
                title=_title(data.question),
            )
            self.db.add(conversation)
            self.db.flush()

        tools = allowed_tools(self.ctx)
        messages: list[dict[str, Any]] = [*history, {"role": "user", "content": data.question}]
        sources: list[dict[str, Any]] = []
        actions: list[AssistantAction] = []
        tokens_in = tokens_out = 0
        answer = ""
        settings = get_settings()
        started = time.monotonic()
        try:
            for _ in range(settings.AI_MAX_TOOL_ROUNDS):
                if time.monotonic() - started > settings.AI_TOTAL_BUDGET_SECONDS:
                    raise AssistantUnavailableError("took too long")
                reply = model.reply(
                    system=system_prompt(self.ctx, sorted({t.label for t in tools})),
                    messages=messages,
                    tools=[t.spec() for t in tools],
                )
                tokens_in += reply.input_tokens
                tokens_out += reply.output_tokens
                if reply.stop_reason != "tool_use" or not reply.tool_calls:
                    answer = reply.text
                    break
                messages.append({"role": "assistant", "content": reply.content})
                results = [
                    self._run_tool(call, conversation, sources, actions)
                    for call in reply.tool_calls
                ]
                messages.append({"role": "user", "content": results})
            else:
                answer = (
                    "That needed more steps than I can take for one question. Try asking about "
                    "one thing at a time."
                )
        except AssistantUnavailableError as exc:
            self.db.rollback()  # nothing from this attempt is kept
            logger.warning("assistant_unavailable", extra={"reason": str(exc)})
            raise AssistantUnavailable() from exc

        if not answer:
            answer = "I couldn't put an answer together for that. Could you ask it another way?"
        now = utc_now()
        question = AssistantMessage(
            organization_id=self.ctx.organization.id, conversation_id=conversation.id,
            role=AssistantRole.USER, content=data.question, sources=[], created_at=now,
        )  # fmt: skip
        reply_message = AssistantMessage(
            organization_id=self.ctx.organization.id,
            conversation_id=conversation.id,
            role=AssistantRole.ASSISTANT,
            content=answer,
            sources=_unique(sources),
            input_tokens=tokens_in,
            output_tokens=tokens_out,
            created_at=now + timedelta(microseconds=1),
        )
        self.db.add_all([question, reply_message])
        self.db.flush()
        for action in actions:
            action.message_id = reply_message.id
        conversation.updated_at = now
        self.db.commit()
        # Ids and counts only: never the question, answer or business data.
        logger.info(
            "assistant_answered",
            extra={
                "conversation_id": str(conversation.id),
                "tools": [s["tool"] for s in sources],
                "input_tokens": tokens_in,
                "output_tokens": tokens_out,
            },
        )
        return AskOut(
            conversation=ConversationOut.model_validate(conversation),
            question=self._message_view(question, []),
            answer=self._message_view(reply_message, actions),
        )

    def _run_tool(
        self,
        call: dict[str, Any],
        conversation: AssistantConversation,
        sources: list[dict[str, Any]],
        actions: list[AssistantAction],
    ) -> dict[str, Any]:
        """One tool call → a tool_result block. Failures go back to the model as errors it can
        explain, never as exceptions to the person."""

        def result(content: dict[str, Any], *, error: bool = False) -> dict[str, Any]:
            return {
                "type": "tool_result",
                "tool_use_id": call.get("id"),
                "content": json.dumps(content, ensure_ascii=False, default=str),
                "is_error": error,
            }

        tool = TOOLS.get(str(call.get("name")))
        if tool is None or not self.ctx.can(tool.permission):
            return result({"error": "This isn't available to the signed-in person."}, error=True)
        try:
            data = tool.input_model.model_validate(call.get("input") or {})
        except ValidationError as exc:
            problems = "; ".join(
                f"{'.'.join(str(p) for p in e['loc']) or 'input'}: {e['msg']}" for e in exc.errors()
            )
            return result({"error": f"Invalid input: {problems}"[:500]}, error=True)
        try:
            with self.db.begin_nested():  # a failed lookup can't break the rest of the answer
                outcome = tool.handler(self.db, self.ctx, data)
        except NotFoundError:
            return result({"error": "Not found in this business."}, error=True)
        except AppError as exc:
            return result({"error": exc.message}, error=True)
        except Exception:
            logger.exception("assistant_tool_failed", extra={"tool": tool.name})
            return result(
                {"error": "That lookup failed. Tell the person to try again."}, error=True
            )

        if isinstance(outcome, ProposedAction):
            action = AssistantAction(
                organization_id=self.ctx.organization.id,
                conversation_id=conversation.id,
                user_id=self.ctx.user.id,
                kind=ActionKind.CREATE_TASK,
                payload=outcome.payload,
                summary=outcome.summary[:300],
                status=ActionStatus.PROPOSED,
            )
            self.db.add(action)
            self.db.flush()
            actions.append(action)
            sources.append({"tool": tool.name, "label": tool.label, "period": None})
            return result(
                {
                    "status": "waiting_for_the_person_to_confirm",
                    "summary": outcome.summary,
                    "note": "Nothing is created yet. A Confirm button is shown with your answer.",
                }
            )
        sources.append({"tool": tool.name, "label": outcome.label, "period": outcome.period})
        return result(outcome.data)

    # ---- conversations -------------------------------------------------------------------

    def _conversation(self, conversation_id: uuid.UUID) -> AssistantConversation:
        conversation = self.db.scalar(
            select(AssistantConversation).where(
                AssistantConversation.id == conversation_id,
                AssistantConversation.organization_id == self.ctx.organization.id,
                AssistantConversation.user_id == self.ctx.user.id,  # private to the asker
            )
        )
        if conversation is None:
            raise NotFoundError(
                "We couldn't find this conversation.", code="CONVERSATION_NOT_FOUND"
            )
        return conversation

    def _history(self, conversation: AssistantConversation) -> list[dict[str, Any]]:
        rows = list(
            self.db.scalars(
                select(AssistantMessage)
                .where(AssistantMessage.conversation_id == conversation.id)
                .order_by(AssistantMessage.created_at.desc())
                .limit(HISTORY_MESSAGES)
            )
        )[::-1]
        if rows and rows[0].role is AssistantRole.ASSISTANT:
            rows = rows[1:]  # the model expects the conversation to start with the person
        return [
            {"role": "user" if m.role is AssistantRole.USER else "assistant", "content": m.content}
            for m in rows
        ]

    def list_conversations(self) -> list[ConversationOut]:
        rows = self.db.scalars(
            select(AssistantConversation)
            .where(
                AssistantConversation.organization_id == self.ctx.organization.id,
                AssistantConversation.user_id == self.ctx.user.id,
            )
            .order_by(AssistantConversation.updated_at.desc())
            .limit(50)
        )
        return [ConversationOut.model_validate(c) for c in rows]

    def conversation(self, conversation_id: uuid.UUID) -> ConversationDetailOut:
        conversation = self._conversation(conversation_id)
        messages = list(
            self.db.scalars(
                select(AssistantMessage)
                .where(AssistantMessage.conversation_id == conversation.id)
                .order_by(AssistantMessage.created_at)
            )
        )
        actions = list(
            self.db.scalars(
                select(AssistantAction).where(AssistantAction.conversation_id == conversation.id)
            )
        )
        by_message: dict[uuid.UUID, list[AssistantAction]] = {}
        for a in actions:
            if a.message_id:
                by_message.setdefault(a.message_id, []).append(a)
        return ConversationDetailOut(
            **ConversationOut.model_validate(conversation).model_dump(),
            messages=[self._message_view(m, by_message.get(m.id, [])) for m in messages],
        )

    def delete_conversation(self, conversation_id: uuid.UUID) -> None:
        """The person removes their own chat history (answers only; nothing in the business)."""
        self.db.delete(self._conversation(conversation_id))
        self.db.commit()

    @staticmethod
    def _message_view(message: AssistantMessage, actions: list[AssistantAction]) -> MessageOut:
        return MessageOut(
            id=message.id,
            role=message.role,
            content=message.content,
            sources=[SourceOut(**s) for s in message.sources or []],
            actions=[ActionOut.model_validate(a) for a in actions],
            created_at=message.created_at,
        )

    # ---- confirming actions --------------------------------------------------------------

    def _action(self, action_id: uuid.UUID, *, lock: bool = False) -> AssistantAction:
        stmt = select(AssistantAction).where(
            AssistantAction.id == action_id,
            AssistantAction.organization_id == self.ctx.organization.id,
            AssistantAction.user_id == self.ctx.user.id,
        )
        action = self.db.scalar(stmt.with_for_update() if lock else stmt)
        if action is None:
            raise NotFoundError("We couldn't find this suggestion.", code="ACTION_NOT_FOUND")
        return action

    def confirm(self, action_id: uuid.UUID) -> ActionOut:
        """Runs a proposed action through the normal service (with today's permissions). Safe
        to repeat: a confirmed action returns its earlier result."""
        action = self._action(action_id, lock=True)
        if action.status is ActionStatus.CONFIRMED:
            return ActionOut.model_validate(action)
        if action.status is not ActionStatus.PROPOSED:
            raise ConflictError("This suggestion was already dismissed.", code="ACTION_CLOSED")
        if utc_now() - action.created_at > ACTION_TTL:
            raise ConflictError(
                "This suggestion has expired. Ask the assistant again.", code="ACTION_EXPIRED"
            )
        if not self.ctx.can(Permission.TASKS_USE):
            raise PermissionDeniedError()

        action.status = ActionStatus.CONFIRMED
        action.decided_at = utc_now()
        try:
            task = TaskService(self.db, self.ctx).create(TaskCreate.model_validate(action.payload))
        except (AppError, ValidationError) as exc:
            self.db.rollback()
            action = self._action(action_id, lock=True)
            action.status = ActionStatus.FAILED
            action.decided_at = utc_now()
            action.error = (exc.message if isinstance(exc, AppError) else "Invalid task details")[
                :300
            ]
            self.db.commit()
            return ActionOut.model_validate(action)
        action.result = {"task_id": str(task.id), "title": task.title, "link": task_link(task.id)}
        record_activity(
            self.db,
            "assistant.action_confirmed",
            organization_id=self.ctx.organization.id,
            user_id=self.ctx.user.id,
            entity_type="task",
            entity_id=task.id,
            details={"kind": action.kind.value},
            ip_address=self.ctx.client.ip_address,
        )
        self.db.commit()
        return ActionOut.model_validate(action)

    def cancel(self, action_id: uuid.UUID) -> ActionOut:
        action = self._action(action_id, lock=True)
        if action.status is ActionStatus.PROPOSED:
            action.status = ActionStatus.CANCELLED
            action.decided_at = utc_now()
            self.db.commit()
        return ActionOut.model_validate(action)


def _title(question: str) -> str:
    text = " ".join(question.split())
    return text if len(text) <= 80 else text[:77].rstrip() + "…"


def _unique(sources: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[tuple[Any, ...]] = set()
    out = []
    for s in sources:
        key = (s["tool"], s["label"], s["period"])
        if key not in seen:
            seen.add(key)
            out.append(s)
    return out
