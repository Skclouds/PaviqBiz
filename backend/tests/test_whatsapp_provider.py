"""The Meta WhatsApp Cloud API client: request shape and error classification (no network)."""

import json
from collections.abc import Callable

import httpx
import pytest

from app.core.config import get_settings
from app.messaging.whatsapp import (
    Document,
    MetaCloudProvider,
    TemplateMessage,
    WhatsAppAccount,
    WhatsAppError,
    clean_param,
)

ACCOUNT = WhatsAppAccount(phone_number_id="1055", access_token="EAAG-token")
MESSAGE = TemplateMessage(
    to="919876543210",
    template="paviqbiz_invoice",
    language="en",
    body_params=["Ravi\nKumar", "S-0001", "Sharma Traders", "₹1,000", "Paid in full."],
    document=Document("Invoice-S-0001.pdf", b"%PDF-1.4 test"),
)


def provider(handler: Callable[[httpx.Request], httpx.Response]) -> MetaCloudProvider:
    return MetaCloudProvider(get_settings(), transport=httpx.MockTransport(handler))


def test_uploads_the_pdf_then_sends_the_template() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        assert request.headers["Authorization"] == "Bearer EAAG-token"
        if request.url.path.endswith("/media"):
            assert b"Invoice-S-0001.pdf" in request.content and b"%PDF-1.4 test" in request.content
            return httpx.Response(200, json={"id": "media-77"})
        return httpx.Response(200, json={"messages": [{"id": "wamid.ABC"}]})

    assert provider(handler).send_template(ACCOUNT, MESSAGE) == "wamid.ABC"
    upload, send = seen
    assert upload.url.path.endswith("/1055/media")
    assert send.url.path.endswith("/1055/messages")
    body = json.loads(send.content)
    assert body["to"] == "919876543210" and body["type"] == "template"
    assert body["template"]["name"] == "paviqbiz_invoice"
    assert body["template"]["language"] == {"code": "en"}
    header, params = body["template"]["components"]
    assert header["parameters"][0]["document"] == {
        "id": "media-77",
        "filename": "Invoice-S-0001.pdf",
    }
    assert [p["text"] for p in params["parameters"]][:2] == ["Ravi Kumar", "S-0001"]  # no newlines


@pytest.mark.parametrize(
    ("status", "payload", "transient", "code"),
    [
        (429, {"error": {"code": 130429, "message": "Rate limit hit"}}, True, "130429"),
        (500, {"error": {"code": 1, "message": "Unknown"}}, True, "1"),
        (400, {"error": {"code": 131000, "message": "Something went wrong"}}, True, "131000"),
        (401, {"error": {"code": 190, "message": "Invalid OAuth access token"}}, False, "190"),
        (
            400,
            {"error": {"code": 132001, "message": "Template name does not exist"}},
            False,
            "132001",
        ),
        (
            400,
            {"error": {"code": 131030, "message": "Recipient not in allowed list"}},
            False,
            "131030",
        ),
    ],
)
def test_errors_are_classified(
    status: int, payload: dict[str, object], transient: bool, code: str
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json=payload)

    message = TemplateMessage(
        "919876543210", "paviqbiz_payment_reminder", "en", ["A", "B", "C", "D"]
    )
    with pytest.raises(WhatsAppError) as caught:
        provider(handler).send_template(ACCOUNT, message)
    assert (caught.value.transient, caught.value.code) == (transient, code)
    if code == "190":
        assert "access token" in str(caught.value)  # a plain-English fix, not Meta's jargon


def test_network_errors_are_temporary() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timed out", request=request)

    with pytest.raises(WhatsAppError) as caught:
        provider(handler).check(ACCOUNT)
    assert caught.value.transient is True and caught.value.code == "network"


def test_check_reads_the_number() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["fields"] == "display_phone_number,verified_name"
        return httpx.Response(
            200, json={"display_phone_number": "+91 98220 12345", "verified_name": "Sharma Traders"}
        )

    info = provider(handler).check(ACCOUNT)
    assert (info.display_phone_number, info.verified_name) == ("+91 98220 12345", "Sharma Traders")


def test_template_params_are_cleaned() -> None:
    assert clean_param("Line one\n\tline   two") == "Line one line two"
    assert clean_param("   ") == "-"
