"""Phase 17: WhatsApp and email messages to customers: settings, consent, sending through the
worker, retries, provider failures, delivery status webhooks, costs and limits."""

import hashlib
import hmac
import json
from collections.abc import Callable, Iterator
from contextlib import nullcontext
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.mail.backends import memory_backend
from app.messaging.whatsapp import WhatsAppError, fake_provider
from app.models.base import utc_now
from app.models.job import Job
from app.models.messaging import CustomerMessage
from app.utils.money import business_today
from app.worker import run_once
from tests.helpers import create_customer, join_as_staff, owner_with_business

SETTINGS = "/api/v1/messaging/settings"
MESSAGES = "/api/v1/messages"
APP_SECRET = "test-app-secret"
TODAY = business_today()


@pytest.fixture(autouse=True)
def clean_fake_provider() -> Iterator[None]:
    fake_provider.sent.clear()
    fake_provider.fail_next.clear()
    yield
    fake_provider.fail_next.clear()


def work(db: Session) -> int:
    """Runs the worker once (sharing the test's session); due jobs only."""
    return run_once(lambda: nullcontext(db), "test-worker")


def make_due(db: Session) -> None:
    db.execute(update(Job).where(Job.status == "QUEUED").values(run_at=utc_now()))
    db.commit()


def connect_whatsapp(client: TestClient, **fields: Any) -> dict[str, Any]:
    response = client.patch(
        SETTINGS,
        json={
            "phone_number_id": "123456789012345",
            "waba_id": "998877",
            "access_token": "EAAG-test-token",
            "app_secret": APP_SECRET,
            "cost_per_message": "0.1150",
            **fields,
        },
    )
    assert response.status_code == 200, response.text
    response = client.patch(SETTINGS, json={"whatsapp_enabled": True})
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def consent(client: TestClient, customer_id: str) -> None:
    response = client.patch(
        f"/api/v1/customers/{customer_id}/messaging",
        json={"whatsapp_consent": True, "whatsapp_consent_note": "Asked at the counter"},
    )
    assert response.status_code == 200, response.text


def sale(client: TestClient, customer_id: str, amount: str = "1000", **fields: Any) -> Any:
    response = client.post(
        "/api/v1/sales",
        json={
            "customer_id": customer_id,
            "items": [{"description": "Wiring", "quantity": 1, "unit_price": amount}],
            **fields,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["data"]


def send(client: TestClient, **body: Any) -> Any:
    response = client.post(MESSAGES, json=body)
    assert response.status_code == 201, response.text
    return response.json()["data"]


def message(client: TestClient, message_id: str) -> Any:
    rows = client.get(MESSAGES, params={"page_size": 100}).json()["data"]
    return next(m for m in rows if m["id"] == message_id)


def webhook(client: TestClient, url: str, payload: dict[str, Any], secret: str = APP_SECRET) -> Any:
    body = json.dumps(payload).encode()
    signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    path = url.split("/api/v1", 1)[1]
    return client.post(
        f"/api/v1{path}",
        content=body,
        headers={"X-Hub-Signature-256": signature, "Content-Type": "application/json"},
    )


def status_event(wamid: str, status: str, **extra: Any) -> dict[str, Any]:
    return {
        "object": "whatsapp_business_account",
        "entry": [
            {
                "id": "998877",
                "changes": [
                    {
                        "field": "messages",
                        "value": {
                            "messaging_product": "whatsapp",
                            "metadata": {"phone_number_id": "123456789012345"},
                            "statuses": [
                                {"id": wamid, "status": status, "timestamp": "1791500000", **extra}
                            ],
                        },
                    }
                ],
            }
        ],
    }


def reply_event(sender: str, text: str) -> dict[str, Any]:
    event = status_event("x", "sent")
    value = event["entry"][0]["changes"][0]["value"]
    value.pop("statuses")
    value["messages"] = [{"from": sender, "id": "wamid.in", "type": "text", "text": {"body": text}}]
    return event


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    client.patch(
        "/api/v1/organizations/current",
        json={"email": "accounts@sharmatraders.in", "bank_details": "UPI: sharma@hdfc"},
    )
    return client


@pytest.fixture
def ravi(owner: TestClient) -> dict[str, Any]:
    return create_customer(owner, name="Ravi Kumar", phone="9876543210", email="ravi@example.com")


# ---- settings -------------------------------------------------------------------------------


def test_settings_keep_secrets_write_only(
    owner: TestClient, make_client: Callable[[], TestClient]
) -> None:
    initial = owner.get(SETTINGS).json()["data"]
    assert initial["provider_mode"] == "fake"
    assert initial["whatsapp_enabled"] is False
    assert initial["webhook_url"].endswith(
        f"/api/v1/webhooks/whatsapp/{initial['webhook_url'].rsplit('/', 1)[1]}"
    )
    assert initial["templates"]["INVOICE"] == "paviqbiz_invoice"
    assert "{{5}}" in initial["template_bodies"]["INVOICE"]

    early = owner.patch(SETTINGS, json={"whatsapp_enabled": True})
    assert early.status_code == 422

    data = connect_whatsapp(owner, templates={"REMINDER": "dues_reminder_hi"})
    assert (data["has_access_token"], data["has_app_secret"], data["whatsapp_enabled"]) == (
        True,
        True,
        True,
    )
    assert data["templates"]["REMINDER"] == "dues_reminder_hi"
    assert "EAAG-test-token" not in json.dumps(data) and APP_SECRET not in json.dumps(data)
    bad = owner.patch(
        SETTINGS, json={"phone_number_id": "abc", "templates": {"INVOICE": "Bad Name"}}
    )
    assert bad.status_code == 422

    check = owner.post(f"{SETTINGS}/check").json()["data"]
    assert check["ok"] is True and "test mode" in check["display_phone_number"]

    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    assert staff.get(SETTINGS).status_code == 403
    assert staff.get("/api/v1/messaging/usage").status_code == 200  # staff may see usage


# ---- consent and channel availability -------------------------------------------------------


def test_whatsapp_needs_recorded_consent(owner: TestClient, ravi: dict[str, Any]) -> None:
    connect_whatsapp(owner)
    s = sale(owner, ravi["id"])
    target = {"customer_id": ravi["id"], "kind": "INVOICE", "sale_id": s["id"]}
    preview = owner.post(f"{MESSAGES}/preview", json=target).json()["data"]
    options = {o["channel"]: o for o in preview["options"]}
    assert options["WHATSAPP"]["available"] is False
    assert "agreement" in options["WHATSAPP"]["reason"]
    assert options["EMAIL"] == {
        "channel": "EMAIL",
        "available": True,
        "reason": None,
        "to": "ravi@example.com",
        "template_name": None,
        "estimated_cost": None,
    }
    assert preview["attachment"] == f"Invoice-{s['invoice_number']}.pdf"
    assert (
        f"invoice {s['invoice_number']} from Sharma Traders for ₹1,000" in preview["whatsapp_text"]
    )
    refused = owner.post(MESSAGES, json={**target, "channel": "WHATSAPP"})
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "CANNOT_SEND")

    no_note = owner.patch(
        f"/api/v1/customers/{ravi['id']}/messaging", json={"whatsapp_consent": True}
    )
    assert no_note.status_code == 422
    consent(owner, ravi["id"])
    prefs = owner.get(f"/api/v1/customers/{ravi['id']}/messaging").json()["data"]
    assert (prefs["whatsapp_consent"], prefs["whatsapp_consent_by"]) == (True, "Test User")
    options = {
        o["channel"]: o
        for o in owner.post(f"{MESSAGES}/preview", json=target).json()["data"]["options"]
    }
    assert options["WHATSAPP"]["available"] is True
    assert (options["WHATSAPP"]["to"], options["WHATSAPP"]["estimated_cost"]) == (
        "+919876543210",
        "0.115",
    )


# ---- sending through the worker ---------------------------------------------------------------


def test_whatsapp_invoice_is_sent_with_its_pdf(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    connect_whatsapp(owner)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"], due_date=(TODAY + timedelta(days=15)).isoformat())
    queued = send(
        owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP"
    )
    assert (queued["status"], queued["template_name"], queued["cost_estimate"]) == (
        "QUEUED",
        "paviqbiz_invoice",
        "0.115",
    )
    assert work(db_session) >= 1
    sent = fake_provider.sent[-1]
    assert (sent.to, sent.template, sent.language) == ("919876543210", "paviqbiz_invoice", "en")
    assert sent.body_params[:4] == ["Ravi Kumar", s["invoice_number"], "Sharma Traders", "₹1,000"]
    assert sent.body_params[4].startswith("Amount due: ₹1,000 by ")
    assert sent.document is not None and sent.document.content.startswith(b"%PDF")
    after = message(owner, queued["id"])
    assert (after["status"], after["attempts"]) == ("SENT", 1)
    assert after["sent_at"] is not None and after["preview"].startswith("[WhatsApp template")


def test_delivery_status_webhook(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    settings = connect_whatsapp(owner)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"])
    queued = send(
        owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP"
    )
    work(db_session)
    wamid = db_session.scalars(select(CustomerMessage.provider_message_id)).one()
    assert wamid is not None
    url = settings["webhook_url"]

    pricing = {"billable": True, "pricing_model": "PMP", "category": "utility"}
    assert webhook(owner, url, status_event(wamid, "delivered", pricing=pricing)).status_code == 200
    assert webhook(owner, url, status_event(wamid, "read")).status_code == 200
    assert webhook(owner, url, status_event(wamid, "sent")).status_code == 200  # late, ignored
    after = message(owner, queued["id"])
    assert (after["status"], after["billable"], after["pricing_category"]) == (
        "READ",
        True,
        "utility",
    )
    assert after["delivered_at"] and after["read_at"]

    forged = webhook(owner, url, status_event(wamid, "failed"), secret="wrong")
    assert forged.status_code == 403
    assert message(owner, queued["id"])["status"] == "READ"

    # Meta's one-time verification.
    path = "/api/v1" + url.split("/api/v1", 1)[1]
    ok = owner.get(
        path,
        params={
            "hub.mode": "subscribe",
            "hub.verify_token": settings["verify_token"],
            "hub.challenge": "12345",
        },
    )
    assert (ok.status_code, ok.text) == (200, "12345")
    wrong = owner.get(
        path, params={"hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "1"}
    )
    assert wrong.status_code == 403


def test_failed_delivery_reported_by_whatsapp(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    settings = connect_whatsapp(owner)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"])
    queued = send(
        owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP"
    )
    work(db_session)
    wamid = db_session.scalars(select(CustomerMessage.provider_message_id)).one()
    assert wamid is not None
    error = {
        "code": 131026,
        "title": "Message undeliverable",
        "error_data": {"details": "Not on WhatsApp"},
    }
    webhook(owner, settings["webhook_url"], status_event(wamid, "failed", errors=[error]))
    after = message(owner, queued["id"])
    assert (after["status"], after["error_code"], after["error_message"]) == (
        "FAILED",
        "131026",
        "Not on WhatsApp",
    )
    retried = owner.post(f"{MESSAGES}/{queued['id']}/retry")
    assert retried.status_code == 200 and retried.json()["data"]["status"] == "QUEUED"


def test_temporary_failures_are_retried_then_given_up(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    connect_whatsapp(owner)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"])
    fake_provider.fail_next.append(WhatsAppError("WhatsApp is busy", code="130429", transient=True))
    queued = send(
        owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP"
    )
    work(db_session)
    first = message(owner, queued["id"])
    assert (first["status"], first["attempts"], first["error_code"]) == ("QUEUED", 1, "130429")
    assert first["error_message"].startswith("Will retry")
    assert work(db_session) == 0  # backing off: not due yet
    make_due(db_session)
    work(db_session)
    assert message(owner, queued["id"])["status"] == "SENT"

    # Every attempt fails temporarily: it gives up after 5 tries.
    fake_provider.fail_next.extend(
        WhatsAppError("WhatsApp is busy", code="131000", transient=True) for _ in range(5)
    )
    again = send(owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP")
    for _ in range(5):
        make_due(db_session)
        work(db_session)
    gave_up = message(owner, again["id"])
    assert (gave_up["status"], gave_up["attempts"]) == ("FAILED", 5)
    assert gave_up["error_message"].startswith("Gave up after 5 tries")


def test_permanent_failure_is_not_retried(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    connect_whatsapp(owner)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"])
    fake_provider.fail_next.append(
        WhatsAppError("This template doesn't exist", code="132001", transient=False)
    )
    queued = send(
        owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP"
    )
    work(db_session)
    failed = message(owner, queued["id"])
    assert (failed["status"], failed["attempts"], failed["error_code"]) == ("FAILED", 1, "132001")
    assert failed["cost_estimate"] is None
    make_due(db_session)
    assert work(db_session) == 0


def test_consent_withdrawn_before_sending(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    connect_whatsapp(owner)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"])
    queued = send(
        owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP"
    )
    owner.patch(f"/api/v1/customers/{ravi['id']}/messaging", json={"whatsapp_consent": False})
    work(db_session)
    after = message(owner, queued["id"])
    assert (after["status"], after["error_code"]) == ("FAILED", "no_consent")
    assert fake_provider.sent == []


# ---- email ----------------------------------------------------------------------------------


def test_email_invoice_and_statement_with_attachments(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    s = sale(owner, ravi["id"], "2500")
    first = send(owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="EMAIL")
    send(owner, customer_id=ravi["id"], kind="STATEMENT", channel="EMAIL")
    work(db_session)
    invoice, statement = memory_backend.outbox[-2:]
    assert invoice.to == "ravi@example.com"
    assert invoice.subject == f"Invoice {s['invoice_number']} from Sharma Traders"
    assert (invoice.from_name, invoice.reply_to) == ("Sharma Traders", "accounts@sharmatraders.in")
    assert invoice.attachments[0].filename == f"Invoice-{s['invoice_number']}.pdf"
    assert invoice.attachments[0].content.startswith(b"%PDF")
    assert "UPI: sharma@hdfc" in invoice.text  # payment details when money is due
    assert statement.subject.startswith("Statement of account from Sharma Traders")
    assert "Balance due as of" in statement.text and "₹2,500" in statement.text
    assert message(owner, first["id"])["status"] == "SENT"


def test_email_opt_out_and_reminder_logs_a_follow_up(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    sale(owner, ravi["id"], "800")
    send(owner, customer_id=ravi["id"], kind="REMINDER", channel="EMAIL")
    work(db_session)
    reminder = memory_backend.outbox[-1]
    assert reminder.subject == "Payment reminder from Sharma Traders: ₹800 pending"
    preview = owner.post(
        f"{MESSAGES}/preview", json={"customer_id": ravi["id"], "kind": "REMINDER"}
    ).json()["data"]
    assert (
        "₹800 is pending on your account. Please clear it at your convenience."
        in (preview["whatsapp_text"])
    )
    card = owner.get(f"/api/v1/customers/{ravi['id']}/collections").json()["data"]
    assert card["followups"][0]["kind"] == "EMAIL"
    assert card["followups"][0]["note"] == "Payment reminder sent by email from PaviqBiz"

    owner.patch(f"/api/v1/customers/{ravi['id']}/messaging", json={"email_opt_out": True})
    refused = owner.post(
        MESSAGES, json={"customer_id": ravi["id"], "kind": "REMINDER", "channel": "EMAIL"}
    )
    assert refused.status_code == 409
    assert "asked not to receive emails" in refused.json()["error"]["message"]


def test_transient_email_failure_retries(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    s = sale(owner, ravi["id"])
    memory_backend.fail_next = 1
    queued = send(owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="EMAIL")
    work(db_session)
    assert message(owner, queued["id"])["status"] == "QUEUED"
    make_due(db_session)
    work(db_session)
    assert message(owner, queued["id"])["status"] == "SENT"


# ---- replies, limits, usage -------------------------------------------------------------------


def test_stop_reply_opts_out_and_start_opts_back_in(
    owner: TestClient, ravi: dict[str, Any]
) -> None:
    settings = connect_whatsapp(owner)
    consent(owner, ravi["id"])
    webhook(owner, settings["webhook_url"], reply_event("919876543210", "Stop"))
    prefs = owner.get(f"/api/v1/customers/{ravi['id']}/messaging").json()["data"]
    assert prefs["whatsapp_consent"] is False and prefs["whatsapp_opted_out_at"]
    sale(owner, ravi["id"])
    refused = owner.post(
        MESSAGES, json={"customer_id": ravi["id"], "kind": "REMINDER", "channel": "WHATSAPP"}
    )
    assert "opted out" in refused.json()["error"]["message"]

    webhook(owner, settings["webhook_url"], reply_event("919876543210", "START"))
    prefs = owner.get(f"/api/v1/customers/{ravi['id']}/messaging").json()["data"]
    assert (prefs["whatsapp_consent"], prefs["whatsapp_consent_note"]) == (
        True,
        "Replied START on WhatsApp",
    )


def test_monthly_limit_and_usage(
    owner: TestClient, ravi: dict[str, Any], db_session: Session
) -> None:
    connect_whatsapp(owner, monthly_limit=1)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"])
    send(owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP")
    over = owner.post(
        MESSAGES,
        json={
            "customer_id": ravi["id"],
            "kind": "INVOICE",
            "sale_id": s["id"],
            "channel": "WHATSAPP",
        },
    )
    assert over.status_code == 409 and "limit of 1" in over.json()["error"]["message"]
    send(owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="EMAIL")
    work(db_session)

    usage = owner.get("/api/v1/messaging/usage").json()["data"]
    assert usage["month"] == f"{TODAY:%Y-%m}"
    assert usage["whatsapp"]["sent"] == 1 and usage["email"]["sent"] == 1
    assert usage["whatsapp_estimated_cost"] == "0.12"  # ₹0.1150 rounded for display
    assert (usage["monthly_limit"], usage["whatsapp_counted"], usage["remaining"]) == (1, 1, 0)


def test_cannot_send_for_cancelled_sale_or_another_customers_sale(
    owner: TestClient, ravi: dict[str, Any]
) -> None:
    other = create_customer(owner, name="Meena")
    s = sale(owner, other["id"])
    wrong = owner.post(
        f"{MESSAGES}/preview",
        json={"customer_id": ravi["id"], "kind": "INVOICE", "sale_id": s["id"]},
    )
    assert wrong.status_code == 422
    missing = owner.post(f"{MESSAGES}/preview", json={"customer_id": ravi["id"], "kind": "INVOICE"})
    assert missing.status_code == 422
    nothing = owner.post(
        f"{MESSAGES}/preview", json={"customer_id": ravi["id"], "kind": "REMINDER"}
    )
    assert (nothing.status_code, nothing.json()["error"]["code"]) == (409, "NOTHING_OWED")


def test_webhook_only_updates_its_own_business(
    owner: TestClient,
    ravi: dict[str, Any],
    db_session: Session,
    make_client: Callable[[], TestClient],
) -> None:
    connect_whatsapp(owner)
    consent(owner, ravi["id"])
    s = sale(owner, ravi["id"])
    queued = send(
        owner, customer_id=ravi["id"], kind="INVOICE", sale_id=s["id"], channel="WHATSAPP"
    )
    work(db_session)
    wamid = db_session.scalars(select(CustomerMessage.provider_message_id)).one()
    assert wamid is not None

    other = make_client()
    owner_with_business(other, "other@example.com", "Other Business")
    other_settings = connect_whatsapp(other)
    applied = webhook(other, other_settings["webhook_url"], status_event(wamid, "failed"))
    assert (applied.status_code, applied.text) == (200, "ok 0")
    assert message(owner, queued["id"])["status"] == "SENT"
