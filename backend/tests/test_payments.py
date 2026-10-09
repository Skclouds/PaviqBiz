from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.utils.money import business_today
from tests.helpers import create_customer, join_as_staff, owner_with_business

SALES = "/api/v1/sales"
PAYMENTS = "/api/v1/payments"


def new_sale(client: TestClient, total: int = 1000, **payload: Any) -> dict[str, Any]:
    payload.setdefault("items", [{"description": "Goods", "quantity": 1, "unit_price": total}])
    response = client.post(SALES, json=payload)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def pay(client: TestClient, sale_id: str, amount: Any, **fields: Any) -> Any:
    return client.post(
        f"{SALES}/{sale_id}/payments", json={"amount": amount, "method": "UPI", **fields}
    )


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def test_part_then_full_payment(owner: TestClient) -> None:
    sale = new_sale(owner, 1000)

    first = pay(owner, sale["id"], "400.50", reference="UPI-123")
    assert first.status_code == 201
    partial = first.json()["data"]
    assert (partial["payment_status"], partial["amount_paid"], partial["balance_due"]) == (
        "PARTIAL",
        "400.50",
        "599.50",
    )
    payment = partial["payments"][0]
    assert (payment["amount"], payment["method"], payment["reference"]) == (
        "400.50",
        "UPI",
        "UPI-123",
    )
    assert payment["payment_date"] == str(business_today())  # defaulted

    paid = pay(owner, sale["id"], "599.50", method="CASH").json()["data"]
    assert (paid["payment_status"], paid["balance_due"]) == ("PAID", "0.00")
    assert [p["method"] for p in paid["payments"]] == ["UPI", "CASH"]
    # The sale detail shows its payments too.
    assert len(owner.get(f"{SALES}/{sale['id']}").json()["data"]["payments"]) == 2


@pytest.mark.parametrize(
    ("body", "field", "message"),
    [
        ({"amount": "1000.01"}, "amount", "More than the balance due (₹1,000.00)"),
        ({"amount": 0}, "amount", None),
        ({"amount": "1.001"}, "amount", None),
        ({"amount": 10, "method": "BITCOIN"}, "method", None),
        (
            {"amount": 10, "payment_date": "2000-01-01"},
            "payment_date",
            "Can't be before the sale date",
        ),
        (
            {"amount": 10, "payment_date": str(date.today() + timedelta(days=3))},
            "payment_date",
            "Can't be in the future",
        ),
    ],
)
def test_validation(
    owner: TestClient, body: dict[str, Any], field: str, message: str | None
) -> None:
    sale = new_sale(owner, 1000)
    response = owner.post(f"{SALES}/{sale['id']}/payments", json={"method": "CASH", **body})
    assert response.status_code == 422
    details = {d["field"]: d["message"] for d in response.json()["error"]["details"]}
    assert field in details
    if message:
        assert details[field] == message


def test_fully_paid_and_cancelled_sales_refuse_payments(owner: TestClient) -> None:
    sale = new_sale(owner, 100)
    pay(owner, sale["id"], 100)
    again = pay(owner, sale["id"], 1)
    assert again.json()["error"]["details"][0]["message"] == "This sale is already fully paid"

    other = new_sale(owner, 100)
    owner.post(f"{SALES}/{other['id']}/cancel", json={"reason": "Wrong entry"})
    cancelled = pay(owner, other["id"], 10)
    assert (cancelled.status_code, cancelled.json()["error"]["code"]) == (409, "SALE_CANCELLED")


def test_void_recalculates_and_unlocks_the_sale(owner: TestClient) -> None:
    sale = new_sale(owner, 500)
    payment_id = pay(owner, sale["id"], 500).json()["data"]["payments"][0]["id"]
    locked = owner.put(
        f"{SALES}/{sale['id']}",
        json={"items": [{"description": "X", "quantity": 1, "unit_price": 1}]},
    )
    assert locked.status_code == 409

    assert owner.post(f"{PAYMENTS}/{payment_id}/void", json={"reason": " "}).status_code == 422
    voided = owner.post(f"{PAYMENTS}/{payment_id}/void", json={"reason": "Bounced cheque"})
    assert voided.status_code == 200
    sale_after = voided.json()["data"]
    assert (sale_after["payment_status"], sale_after["amount_paid"]) == ("UNPAID", "0.00")
    assert sale_after["payments"][0]["is_voided"] is True
    assert sale_after["payments"][0]["void_reason"] == "Bounced cheque"

    # Voiding twice is harmless; the sale is editable again.
    assert owner.post(f"{PAYMENTS}/{payment_id}/void", json={"reason": "Again"}).status_code == 200
    edit = owner.put(
        f"{SALES}/{sale['id']}",
        json={"items": [{"description": "X", "quantity": 1, "unit_price": 1}]},
    )
    assert edit.status_code == 200


def test_payment_taken_with_the_sale(owner: TestClient) -> None:
    full = new_sale(owner, 300, payment={"method": "CASH"})
    assert (full["payment_status"], full["payments"][0]["amount"]) == ("PAID", "300.00")
    assert full["payments"][0]["payment_date"] == full["sale_date"]

    part = new_sale(owner, 300, payment={"method": "UPI", "amount": 100, "reference": "TXN9"})
    assert (part["payment_status"], part["balance_due"]) == ("PARTIAL", "200.00")

    too_much = owner.post(
        SALES,
        json={
            "items": [{"description": "X", "quantity": 1, "unit_price": 50}],
            "payment": {"method": "CASH", "amount": 60},
        },
    )
    assert too_much.status_code == 422
    assert too_much.json()["error"]["details"][0]["field"] == "payment.amount"
    # Nothing was saved: the sale and its payment are one transaction.
    assert owner.get(SALES).json()["pagination"]["total"] == 2


def test_overdue(owner: TestClient) -> None:
    today = business_today()
    late = new_sale(
        owner,
        1000,
        sale_date=str(today - timedelta(days=40)),
        due_date=str(today - timedelta(days=10)),
    )
    not_yet = new_sale(owner, 500, due_date=str(today + timedelta(days=5)))
    no_due = new_sale(owner, 200)

    assert owner.get(f"{SALES}/{late['id']}").json()["data"]["is_overdue"] is True
    assert owner.get(f"{SALES}/{not_yet['id']}").json()["data"]["is_overdue"] is False
    overdue_numbers = [
        s["number"] for s in owner.get(SALES, params={"payment": "overdue"}).json()["data"]
    ]
    assert overdue_numbers == [late["number"]]
    assert no_due["is_overdue"] is False

    summary = owner.get(f"{SALES}/summary").json()["data"]
    assert (summary["overdue"], summary["overdue_count"], summary["outstanding"]) == (
        "1000.00",
        1,
        "1700.00",
    )

    pay(owner, late["id"], 600)
    summary = owner.get(f"{SALES}/summary").json()["data"]
    assert (summary["overdue"], summary["overdue_count"]) == ("400.00", 1)
    pay(owner, late["id"], 400)
    assert owner.get(f"{SALES}/summary").json()["data"]["overdue_count"] == 0


def test_payments_list_and_summary(owner: TestClient) -> None:
    ravi = create_customer(owner, name="Ravi Kumar")
    s1 = new_sale(owner, 1000, customer_id=ravi["id"])
    s2 = new_sale(owner, 500)
    pay(owner, s1["id"], 300, method="CASH")
    pay(owner, s1["id"], 200, method="UPI", reference="UPI-777")
    voided_id = pay(owner, s2["id"], 500, method="CARD").json()["data"]["payments"][0]["id"]
    owner.post(f"{PAYMENTS}/{voided_id}/void", json={"reason": "Card declined"})

    listing = owner.get(PAYMENTS).json()
    assert listing["pagination"]["total"] == 2  # voided excluded by default
    assert {p["sale_display_number"] for p in listing["data"]} == {s1["display_number"]}
    assert listing["data"][0]["customer"]["name"] == "Ravi Kumar"
    assert owner.get(PAYMENTS, params={"include_voided": True}).json()["pagination"]["total"] == 3

    def amounts(**params: Any) -> list[str]:
        return [p["amount"] for p in owner.get(PAYMENTS, params=params).json()["data"]]

    assert amounts(method="CASH") == ["300.00"]
    assert sorted(amounts(q="ravi")) == ["200.00", "300.00"]
    assert amounts(q="upi-777") == ["200.00"]
    assert len(amounts(q=s1["display_number"])) == 2
    assert amounts(customer_id=ravi["id"], method="UPI") == ["200.00"]

    summary = owner.get(f"{PAYMENTS}/summary").json()["data"]
    assert (summary["count"], summary["total"]) == (2, "500.00")
    assert summary["by_method"] == [
        {"method": "CASH", "count": 1, "total": "300.00"},
        {"method": "UPI", "count": 1, "total": "200.00"},
    ]
    tomorrow = str(business_today() + timedelta(days=1))
    assert (
        owner.get(f"{PAYMENTS}/summary", params={"date_from": tomorrow}).json()["data"]["total"]
        == "0.00"
    )


def test_payments_show_in_sale_activity(owner: TestClient) -> None:
    sale = new_sale(owner, 100)
    payment_id = pay(owner, sale["id"], 100).json()["data"]["payments"][0]["id"]
    owner.post(f"{PAYMENTS}/{payment_id}/void", json={"reason": "Duplicate"})
    actions = [e["action"] for e in owner.get(f"{SALES}/{sale['id']}/activity").json()["data"]]
    assert actions[:2] == ["payment.voided", "payment.recorded"]


def test_staff_record_but_cannot_void(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")

    sale = new_sale(staff, 100)
    recorded = pay(staff, sale["id"], 100)
    assert recorded.status_code == 201
    payment_id = recorded.json()["data"]["payments"][0]["id"]
    assert staff.get(PAYMENTS).status_code == 200
    assert staff.post(f"{PAYMENTS}/{payment_id}/void", json={"reason": "Oops"}).status_code == 403
    assert owner.post(f"{PAYMENTS}/{payment_id}/void", json={"reason": "Oops"}).status_code == 200
