"""WhatsApp delivery through Meta's WhatsApp Cloud API.

Business-initiated WhatsApp messages must use templates the business has had approved in its
Meta WhatsApp Manager; documents (invoice PDFs) are uploaded as media first and attached to the
template's header. Every failure is classified as temporary (retry later) or permanent (don't).

Reference: developers.facebook.com/docs/whatsapp/cloud-api (messages, media, webhooks, error
codes), checked October 2026.
"""

import logging
import uuid
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from app.core.config import Settings, get_settings

logger = logging.getLogger("app.messaging")

# Meta error codes worth retrying: throttling, temporary outages, "something went wrong".
TRANSIENT_CODES = frozenset(
    {1, 2, 4, 17, 341, 80007, 130429, 131000, 131016, 131048, 131056, 133004}
)
PERMANENT_HINTS = {
    190: "The WhatsApp access token is invalid or expired. Update it in Settings → Messaging.",
    10: "The access token doesn't have WhatsApp messaging permission.",
    100: "WhatsApp rejected the request (check the phone number ID and template).",
    131026: "The message couldn't be delivered to this number (not on WhatsApp, or blocked).",
    131030: "This number isn't on the allowed list of your WhatsApp test number.",
    131047: "More than 24 hours since the customer last messaged you; a template is required.",
    131051: "Unsupported message type.",
    132000: "The template's variables don't match what was approved in WhatsApp Manager.",
    132001: "This template doesn't exist (or isn't approved) in this language.",
    132007: "The template content breaks WhatsApp policy.",
    132015: "The template is paused because of low quality.",
    132016: "The template is disabled.",
    133010: "This phone number isn't registered with the WhatsApp Cloud API.",
}


class WhatsAppError(Exception):
    def __init__(self, message: str, *, code: str | None = None, transient: bool) -> None:
        super().__init__(message)
        self.code = code
        self.transient = transient


@dataclass(frozen=True)
class WhatsAppAccount:
    phone_number_id: str
    access_token: str


@dataclass(frozen=True)
class Document:
    filename: str
    content: bytes


@dataclass(frozen=True)
class TemplateMessage:
    to: str  # digits with country code, e.g. "919876543210"
    template: str
    language: str
    body_params: list[str]
    document: Document | None = None


@dataclass(frozen=True)
class PhoneInfo:
    display_phone_number: str | None
    verified_name: str | None


class WhatsAppProvider(Protocol):
    def send_template(self, account: WhatsAppAccount, message: TemplateMessage) -> str: ...
    def check(self, account: WhatsAppAccount) -> PhoneInfo: ...


def clean_param(value: str) -> str:
    """WhatsApp template variables can't contain new lines, tabs or 4+ spaces in a row."""
    return " ".join(value.split())[:1000] or "-"


class MetaCloudProvider:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None) -> None:
        self.base = settings.WHATSAPP_GRAPH_URL.rstrip("/")
        self.timeout = settings.WHATSAPP_TIMEOUT_SECONDS
        self.transport = transport  # tests pass httpx.MockTransport

    def _client(self, account: WhatsAppAccount) -> httpx.Client:
        return httpx.Client(
            timeout=self.timeout,
            headers={"Authorization": f"Bearer {account.access_token}"},
            transport=self.transport,
        )

    @staticmethod
    def _raise(response: httpx.Response) -> None:
        try:
            error = response.json().get("error", {})
        except ValueError:
            error = {}
        code = error.get("code")
        if response.status_code == 429 or response.status_code >= 500 or code in TRANSIENT_CODES:
            raise WhatsAppError(
                f"WhatsApp is busy or unavailable (code {code or response.status_code})",
                code=str(code or response.status_code),
                transient=True,
            )
        details = (error.get("error_data") or {}).get("details") or error.get("message") or ""
        hint = PERMANENT_HINTS.get(code) if isinstance(code, int) else None
        raise WhatsAppError(
            hint or f"WhatsApp refused the message: {str(details)[:200]}",
            code=str(code or response.status_code),
            transient=False,
        )

    def _upload(self, client: httpx.Client, account: WhatsAppAccount, document: Document) -> str:
        response = client.post(
            f"{self.base}/{account.phone_number_id}/media",
            data={"messaging_product": "whatsapp", "type": "application/pdf"},
            files={"file": (document.filename, document.content, "application/pdf")},
        )
        if response.status_code >= 400:
            self._raise(response)
        return str(response.json()["id"])

    def send_template(self, account: WhatsAppAccount, message: TemplateMessage) -> str:
        try:
            with self._client(account) as client:
                components: list[dict[str, Any]] = []
                if message.document:
                    media_id = self._upload(client, account, message.document)
                    components.append(
                        {
                            "type": "header",
                            "parameters": [
                                {
                                    "type": "document",
                                    "document": {
                                        "id": media_id,
                                        "filename": message.document.filename,
                                    },
                                }
                            ],
                        }
                    )
                if message.body_params:
                    components.append(
                        {
                            "type": "body",
                            "parameters": [
                                {"type": "text", "text": clean_param(p)}
                                for p in message.body_params
                            ],
                        }
                    )
                response = client.post(
                    f"{self.base}/{account.phone_number_id}/messages",
                    json={
                        "messaging_product": "whatsapp",
                        "recipient_type": "individual",
                        "to": message.to,
                        "type": "template",
                        "template": {
                            "name": message.template,
                            "language": {"code": message.language},
                            "components": components,
                        },
                    },
                )
                if response.status_code >= 400:
                    self._raise(response)
                return str(response.json()["messages"][0]["id"])
        except httpx.TransportError as exc:  # timeouts, DNS, connection refused
            raise WhatsAppError(
                f"Couldn't reach WhatsApp ({type(exc).__name__})", code="network", transient=True
            ) from exc

    def check(self, account: WhatsAppAccount) -> PhoneInfo:
        try:
            with self._client(account) as client:
                response = client.get(
                    f"{self.base}/{account.phone_number_id}",
                    params={"fields": "display_phone_number,verified_name"},
                )
                if response.status_code >= 400:
                    self._raise(response)
                data = response.json()
                return PhoneInfo(data.get("display_phone_number"), data.get("verified_name"))
        except httpx.TransportError as exc:
            raise WhatsAppError(
                f"Couldn't reach WhatsApp ({type(exc).__name__})", code="network", transient=True
            ) from exc


@dataclass
class FakeProvider:
    """Development and tests: accepts messages without sending anything. `fail_next` holds
    errors to raise on the next sends (to exercise retries and failures)."""

    sent: list[TemplateMessage] = field(default_factory=list)
    fail_next: list[WhatsAppError] = field(default_factory=list)

    def send_template(self, account: WhatsAppAccount, message: TemplateMessage) -> str:
        if self.fail_next:
            raise self.fail_next.pop(0)
        self.sent.append(message)
        return f"wamid.fake.{uuid.uuid4().hex}"

    def check(self, account: WhatsAppAccount) -> PhoneInfo:
        return PhoneInfo("+91 00000 00000 (test mode)", "Test mode: nothing is sent")


fake_provider = FakeProvider()


def get_provider(settings: Settings | None = None) -> WhatsAppProvider | None:
    """None when WhatsApp is turned off for this deployment."""
    settings = settings or get_settings()
    mode = settings.whatsapp_provider
    if mode == "meta":
        return MetaCloudProvider(settings)
    if mode == "fake":
        return fake_provider
    return None
