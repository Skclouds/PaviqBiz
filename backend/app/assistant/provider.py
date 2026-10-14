"""The language model behind the assistant: Claude, through Anthropic's Messages API.

The model only ever sees the system rules, the conversation, and the results of PaviqBiz tools
it asked for. It never gets database access or credentials. Tool use is described with JSON
schemas; the model replies with text or tool calls, and we send tool results back.

Reference: docs.anthropic.com Messages API and tool use (content blocks `text`, `tool_use`,
`tool_result`; `stop_reason: "tool_use"`), checked October 2026.
"""

from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.core.config import Settings, get_settings

ANTHROPIC_VERSION = "2023-06-01"


class AssistantUnavailableError(Exception):
    """The model couldn't be reached or refused the request. Safe, general message."""


@dataclass(frozen=True)
class ModelReply:
    content: list[dict[str, Any]]  # content blocks, sent back verbatim on the next turn
    stop_reason: str
    input_tokens: int = 0
    output_tokens: int = 0

    @property
    def text(self) -> str:
        return "\n".join(b["text"] for b in self.content if b.get("type") == "text").strip()

    @property
    def tool_calls(self) -> list[dict[str, Any]]:
        return [b for b in self.content if b.get("type") == "tool_use"]


class AssistantModel(Protocol):
    def reply(
        self, *, system: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> ModelReply: ...


class AnthropicModel:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None) -> None:
        self._key = settings.ANTHROPIC_API_KEY or ""
        self.model = settings.AI_MODEL
        self.url = settings.AI_API_URL.rstrip("/") + "/messages"
        self.timeout = settings.AI_TIMEOUT_SECONDS
        self.max_tokens = settings.AI_MAX_OUTPUT_TOKENS
        self.transport = transport  # tests pass httpx.MockTransport

    def reply(
        self, *, system: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> ModelReply:
        try:
            with httpx.Client(timeout=self.timeout, transport=self.transport) as client:
                response = client.post(
                    self.url,
                    headers={
                        "x-api-key": self._key,
                        "anthropic-version": ANTHROPIC_VERSION,
                        "content-type": "application/json",
                    },
                    json={
                        "model": self.model,
                        "max_tokens": self.max_tokens,
                        "system": system,
                        "messages": messages,
                        "tools": tools,
                    },
                )
        except httpx.TransportError as exc:
            raise AssistantUnavailableError("network") from exc
        if response.status_code >= 400:
            # 429 rate limit, 529 overloaded, 5xx outages, 401/403 bad key: all "not available".
            raise AssistantUnavailableError(f"http {response.status_code}")
        data = response.json()
        usage = data.get("usage") or {}
        return ModelReply(
            content=list(data.get("content") or []),
            stop_reason=str(data.get("stop_reason") or "end_turn"),
            input_tokens=int(usage.get("input_tokens") or 0),
            output_tokens=int(usage.get("output_tokens") or 0),
        )


def get_model(settings: Settings | None = None) -> AssistantModel | None:
    """None when the assistant is turned off for this deployment."""
    settings = settings or get_settings()
    if settings.AI_PROVIDER == "anthropic" and settings.ANTHROPIC_API_KEY:
        return AnthropicModel(settings)
    return None
