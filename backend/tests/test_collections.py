"""Phase 15: customer statements, promises to pay, reminders, follow-ups and the worklist."""

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models.collection import PaymentPromise
from app.services.collection_service import dispatch_promise_alerts
from app.utils.money import business_today
from app.utils.reminders import InvoiceDue, build_reminder, inr, whatsapp_number
from tests.helpers import create_customer, join_as_staff, owner_with_business

TODAY = business_today()
ORG = "/api/v1/organizations/current"
COLLECTIONS = "/api/v1/collections"


def ago(days: int) -> str:
    return (TODAY - timedelta(days=days)).isoformat()


def ahead(days: int) -> str:
    return (TODAY + timedelta(days=days)).isoformat()


def sale(client: TestClient, customer_id: str | None, amount: str, on: str, **fields: Any) -> Any:
    response = client.post(
        "/api/v1/sales",
        json={
            "customer_id": customer_id,
            "sale_date": on,
            "items": [{"description": "Goods", "quantity": 1, "unit_price": amount}],
            **fields,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["data"]


def pay(client: TestClient, sale_id: str, amount: str, on: str) -> Any:
    response = client.post(
        f"/api/v1/sales/{sale_id}/payments",
        json={"amount": amount, "payment_date": on, "method": "UPI", "reference": "UPI-1"},
    )
    assert response.status_code == 201, response.text
    return response.json()["data"]


def promise(client: TestClient, customer_id: str, amount: str, when: str) -> Any:
    response = client.post(
        f"/api/v1/customers/{customer_id}/promises",
        json={"amount": amount, "promised_date": when, "note": "Will pay after Diwali"},
    )
    assert response.status_code == 201, response.text
    return response.json()["data"]


def overview(client: TestClient, customer_id: str) -> Any:
    response = client.get(f"/api/v1/customers/{customer_id}/collections")
    assert response.status_code == 200, response.text
    return response.json()["data"]


def backdate(db: Session, promise_id: str, made_on: date, promised: date) -> None:
    db.execute(
        update(PaymentPromise)
        .where(PaymentPromise.id == promise_id)
        .values(made_on=made_on, promised_date=promised)
    )
    db.flush()


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    client.patch(ORG, json={"bank_details": "HDFC Bank · A/c 5010 · UPI sharma@hdfc"})
    return client


@pytest.fixture
def ravi(owner: TestClient) -> dict[str, Any]:
    return create_customer(owner, name="Ravi Kumar", phone="9876543210")


@pytest.fixture
def books(owner: TestClient, ravi: dict[str, Any]) -> dict[str, Any]:
    """Ravi: 1000 (due 30 days ago, 400 paid), 500 (due 5 days ago, 200 paid), 300 (no due
    date). Plus a cancelled sale and a voided payment that must not count."""
    first = sale(owner, ravi["id"], "1000", ago(40), due_date=ago(30))
    second = sale(owner, ravi["id"], "500", ago(20), due_date=ago(5))
    third = sale(owner, ravi["id"], "300", ago(5))
    pay(owner, first["id"], "400", ago(35))
    pay(owner, second["id"], "200", ago(3))
    wrong = pay(owner, third["id"], "100", ago(2))
    owner.post(
        f"/api/v1/payments/{wrong['payments'][0]['id']}/void", json={"reason": "Bounced cheque"}
    )
    cancelled = sale(owner, ravi["id"], "9999", ago(10))
    owner.post(f"/api/v1/sales/{cancelled['id']}/cancel", json={"reason": "Entered twice"})
    return {"first": first, "second": second, "third": third}


# ---- statement ------------------------------------------------------------------------------


def test_statement_running_balance_open_invoices_and_ageing(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any]
) -> None:
    response = owner.get(
        f"/api/v1/customers/{ravi['id']}/statement",
        params={"date_from": ago(25), "date_to": TODAY.isoformat()},
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["opening_balance"] == "600.00"  # 1000 billed − 400 received before the period
    assert [
        (e["kind"], e["reference"], e["debit"], e["credit"], e["balance"]) for e in data["entries"]
    ] == [
        ("sale", books["second"]["invoice_number"], "500.00", None, "1100.00"),
        ("sale", books["third"]["invoice_number"], "300.00", None, "1400.00"),
        ("payment", books["second"]["invoice_number"], None, "200.00", "1200.00"),
    ]
    assert data["entries"][2]["description"] == "Payment received (UPI, ref UPI-1)"
    assert (data["total_billed"], data["total_received"], data["closing_balance"]) == (
        "800.00",
        "200.00",
        "1200.00",
    )
    assert data["outstanding"] == "1200.00"  # closing balance to today = what's owed
    assert [(i["balance"], i["days_overdue"]) for i in data["open_invoices"]] == [
        ("600.00", 30),
        ("300.00", 5),
        ("300.00", None),
    ]
    assert data["ageing"] == {
        "not_due": "300.00",
        "d1_30": "900.00",
        "d31_60": "0.00",
        "d61_90": "0.00",
        "over_90": "0.00",
    }


def test_statement_defaults_validation_and_pdf(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any]
) -> None:
    url = f"/api/v1/customers/{ravi['id']}/statement"
    data = owner.get(url).json()["data"]
    assert data["date_to"] == TODAY.isoformat()
    assert data["date_from"].endswith("-04-01")  # start of the financial year
    bad = owner.get(url, params={"date_from": ago(1), "date_to": ago(5)})
    assert bad.status_code == 422

    pdf = owner.get(f"{url}.pdf", params={"download": True})
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.headers["content-disposition"].startswith(
        'attachment; filename="Statement-Ravi-Kumar'
    )
    assert pdf.content.startswith(b"%PDF")


# ---- promises -------------------------------------------------------------------------------


def test_promise_is_kept_by_payments_in_its_window(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any]
) -> None:
    made = promise(owner, ravi["id"], "500", ahead(3))
    assert (made["outcome"], made["paid_towards"], made["made_on"]) == (
        "PENDING",
        "0.00",
        TODAY.isoformat(),
    )
    pay(owner, books["first"]["id"], "300", TODAY.isoformat())
    assert overview(owner, ravi["id"])["promise"]["paid_towards"] == "300.00"
    pay(owner, books["first"]["id"], "300", TODAY.isoformat())
    card = overview(owner, ravi["id"])
    assert (card["promise"]["outcome"], card["promise"]["paid_towards"]) == ("KEPT", "500.00")
    kept = owner.post(f"{COLLECTIONS}/promises/{made['id']}/cancel", json={})
    assert (kept.status_code, kept.json()["error"]["code"]) == (409, "PROMISE_KEPT")


def test_promise_validation(owner: TestClient, ravi: dict[str, Any], books: dict[str, Any]) -> None:
    url = f"/api/v1/customers/{ravi['id']}/promises"
    too_much = owner.post(url, json={"amount": "5000", "promised_date": ahead(2)})
    past = owner.post(url, json={"amount": "100", "promised_date": ago(1)})
    far = owner.post(url, json={"amount": "100", "promised_date": ahead(400)})
    assert too_much.status_code == past.status_code == far.status_code == 422
    assert "₹1,200" in too_much.json()["error"]["details"][0]["message"]

    clear = create_customer(owner, name="Paid Up")
    nothing = owner.post(
        f"/api/v1/customers/{clear['id']}/promises",
        json={"amount": "100", "promised_date": ahead(2)},
    )
    assert (nothing.status_code, nothing.json()["error"]["code"]) == (409, "NOTHING_OWED")


def test_new_promise_replaces_pending_one_and_broken_is_detected(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any], db_session: Session
) -> None:
    first = promise(owner, ravi["id"], "500", ahead(2))
    second = promise(owner, ravi["id"], "800", ahead(7))
    card = overview(owner, ravi["id"])
    assert card["promise"]["id"] == second["id"]
    replaced = next(p for p in card["promises"] if p["id"] == first["id"])
    assert (replaced["outcome"], replaced["cancel_reason"]) == (
        "CANCELLED",
        "Replaced by a new promise",
    )

    backdate(db_session, second["id"], TODAY - timedelta(days=10), TODAY - timedelta(days=1))
    assert overview(owner, ravi["id"])["promise"]["outcome"] == "BROKEN"
    withdrawn = owner.post(
        f"{COLLECTIONS}/promises/{second['id']}/cancel", json={"reason": "Settled by phone"}
    )
    assert withdrawn.json()["data"]["outcome"] == "CANCELLED"
    assert overview(owner, ravi["id"])["promise"] is None
    actions = [
        a["action"] for a in owner.get(f"/api/v1/customers/{ravi['id']}/activity").json()["data"]
    ]
    assert actions.count("promise.created") == 2 and "promise.cancelled" in actions


# ---- worklist -------------------------------------------------------------------------------


def test_worklist_views_sorting_and_summary(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any], db_session: Session
) -> None:
    meena = create_customer(owner, name="Meena Stores")
    sale(owner, meena["id"], "2000", ago(1), due_date=ahead(10))  # owes, nothing overdue
    sale(owner, None, "700", ago(1))  # walk-in: not chased here
    paid_up = create_customer(owner, name="Paid Up")
    paid = sale(owner, paid_up["id"], "100", ago(1))
    pay(owner, paid["id"], "100", ago(1))

    def view(**params: Any) -> list[str]:
        response = owner.get(COLLECTIONS, params=params)
        assert response.status_code == 200, response.text
        return [r["name"] for r in response.json()["data"]]

    assert view() == ["Ravi Kumar", "Meena Stores"]  # most overdue first
    assert view(sort="-outstanding") == ["Meena Stores", "Ravi Kumar"]
    assert view(view="overdue") == ["Ravi Kumar"]
    assert view(q="98765") == ["Ravi Kumar"]
    assert view(view="promised") == []

    due = promise(owner, meena["id"], "1000", TODAY.isoformat())
    assert view(view="due_today") == ["Meena Stores"]
    later = promise(owner, ravi["id"], "500", ahead(5))
    backdate(db_session, later["id"], TODAY - timedelta(days=9), TODAY - timedelta(days=2))
    assert view(view="broken") == ["Ravi Kumar"]
    assert view(view="promised") == ["Meena Stores"]

    row = owner.get(COLLECTIONS, params={"view": "broken"}).json()["data"][0]
    assert (row["outstanding"], row["overdue"], row["open_invoices"], row["days_late"]) == (
        "1200.00",
        "900.00",
        3,
        30,
    )
    assert row["last_payment_date"] == ago(3)  # the voided payment doesn't count
    assert row["promise"]["outcome"] == "BROKEN"

    summary = owner.get(f"{COLLECTIONS}/summary").json()["data"]
    assert summary == {
        "customers_owing": 2,
        "outstanding": "3200.00",
        "overdue": "900.00",
        "overdue_customers": 1,
        "promised_pending": "1000.00",
        "promises_due_today": 1,
        "promises_due_today_amount": "1000.00",
        "broken_promises": 1,
    }
    assert due["outcome"] == "PENDING"


# ---- reminders and follow-ups ---------------------------------------------------------------


def test_reminder_is_prepared_not_sent(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any]
) -> None:
    promise(owner, ravi["id"], "600", ahead(4))
    url = f"/api/v1/customers/{ravi['id']}/reminder"
    friendly = owner.get(url).json()["data"]
    message = friendly["message"]
    assert message.startswith("Namaste Ravi Kumar,")
    assert "₹1,200 is pending on your account, of which ₹900 is past its due date." in message
    assert f"• {books['first']['invoice_number']} of " in message and "(30 days late)" in message
    assert "₹600 by" in message  # the pending promise
    assert "UPI sharma@hdfc" in message  # payment details from business settings
    assert friendly["whatsapp_number"] == "919876543210"
    assert (friendly["outstanding"], friendly["overdue"]) == ("1200.00", "900.00")

    firm = owner.get(url, params={"tone": "firm"}).json()["data"]["message"]
    assert firm.startswith("Dear Ravi Kumar,")
    assert (
        "₹900 on your account with Sharma Traders is overdue (the oldest invoice by 30 days)"
        in firm
    )

    clear = create_customer(owner, name="Paid Up")
    assert owner.get(f"/api/v1/customers/{clear['id']}/reminder").status_code == 409


def test_reminder_text_builder() -> None:
    invoices = [
        InvoiceDue(f"S-{n:04d}", date(2026, 9, 1), date(2026, 9, 15), Decimal("1000.50"), 24)
        for n in range(10)
    ]
    text = build_reminder(
        tone="friendly",
        customer_name="Asha",
        business_name="Gupta Kirana",
        invoices=invoices,
        payment_details=None,
        promise=None,
    )
    assert text.count("• S-") == 8
    assert "• and 2 more (₹2,001)" in text
    assert "Total: ₹10,005" in text
    assert "You can pay to" not in text
    assert inr(Decimal("125000.5")) == "₹1,25,000.50"
    assert whatsapp_number("+919876543210") == "919876543210"
    assert whatsapp_number("02012345678") is None and whatsapp_number(None) is None


def test_followups_are_logged_and_shown(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any]
) -> None:
    url = f"/api/v1/customers/{ravi['id']}/followups"
    assert (
        owner.post(url, json={"kind": "WHATSAPP", "note": "Sent friendly reminder"}).status_code
        == 201
    )
    call = owner.post(url, json={"kind": "CALL", "note": "Said he'll pay Friday"})
    assert call.json()["data"]["created_by_name"] == "Test User"
    assert owner.post(url, json={"kind": "TELEGRAM"}).status_code == 422

    card = overview(owner, ravi["id"])
    assert [f["kind"] for f in card["followups"]] == ["CALL", "WHATSAPP"]
    row = owner.get(COLLECTIONS).json()["data"][0]
    assert row["last_followup_kind"] == "CALL"
    actions = [
        a["action"] for a in owner.get(f"/api/v1/customers/{ravi['id']}/activity").json()["data"]
    ]
    assert actions.count("collection.followup") == 2


# ---- worker alerts --------------------------------------------------------------------------


def test_promise_alerts_go_out_once(
    owner: TestClient, ravi: dict[str, Any], books: dict[str, Any], db_session: Session
) -> None:
    today_promise = promise(owner, ravi["id"], "500", TODAY.isoformat())
    meena = create_customer(owner, name="Meena Stores")
    sale(owner, meena["id"], "800", ago(10))
    missed = promise(owner, meena["id"], "800", ahead(3))
    backdate(db_session, missed["id"], TODAY - timedelta(days=6), TODAY - timedelta(days=1))
    kept_customer = create_customer(owner, name="Kept Co")
    kept_sale = sale(owner, kept_customer["id"], "300", ago(2))
    kept = promise(owner, kept_customer["id"], "300", TODAY.isoformat())
    pay(owner, kept_sale["id"], "300", TODAY.isoformat())

    now = datetime.now(UTC)
    assert dispatch_promise_alerts(db_session, now) == 2
    assert dispatch_promise_alerts(db_session, now) == 0  # already alerted
    notes = owner.get("/api/v1/notifications").json()["data"]
    titles = {n["title"]: n for n in notes}
    assert "Ravi Kumar promised ₹500 today" in titles
    assert "Missed: Meena Stores promised ₹800" in titles
    assert titles["Ravi Kumar promised ₹500 today"]["link"] == f"/customers/{ravi['id']}"
    assert not any("Kept Co" in t for t in titles)
    alerted = db_session.scalars(
        select(PaymentPromise.due_alerted_at).where(PaymentPromise.id == kept["id"])
    ).one()
    assert alerted is not None and today_promise["outcome"] == "PENDING"


# ---- permissions ------------------------------------------------------------------------------


def test_staff_can_chase_dues(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    customer = create_customer(owner, name="Ravi Kumar")
    sale(owner, customer["id"], "500", ago(1))

    assert staff.get(COLLECTIONS).status_code == 200
    assert staff.get(f"/api/v1/customers/{customer['id']}/statement").status_code == 200
    made = staff.post(
        f"/api/v1/customers/{customer['id']}/promises",
        json={"amount": "500", "promised_date": ahead(1)},
    )
    assert made.status_code == 201
    assert made.json()["data"]["created_by_name"] == "Test User"
