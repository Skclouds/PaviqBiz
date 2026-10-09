from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.helpers import (
    create_customer,
    create_product,
    join_as_staff,
    owner_with_business,
)

SALES = "/api/v1/sales"


def create_sale(client: TestClient, **payload: Any) -> dict[str, Any]:
    payload.setdefault("items", [{"description": "Misc", "quantity": 1, "unit_price": 100}])
    response = client.post(SALES, json=payload)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def _pay(client: TestClient, sale_id: str, amount: int) -> None:
    response = client.post(f"{SALES}/{sale_id}/payments", json={"amount": amount, "method": "CASH"})
    assert response.status_code == 201, response.text


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def test_sale_with_product_and_ad_hoc_lines(owner: TestClient) -> None:
    customer = create_customer(owner, name="Sharma Traders", phone="9876543210")
    bulb = create_product(owner, name="LED Bulb", price="120", tax_rate=18, unit="pcs")

    sale = create_sale(
        owner,
        customer_id=customer["id"],
        items=[
            {"product_id": bulb["id"], "quantity": 10, "discount": "100"},
            {"description": "Delivery", "quantity": 1, "unit_price": "50"},
        ],
    )

    assert sale["display_number"] == "S-0001"
    assert sale["customer"] == {
        "id": customer["id"],
        "name": "Sharma Traders",
        "phone": "+919876543210",
    }
    assert sale["sale_date"]  # defaulted to today (business timezone)
    first, second = sale["items"]
    # Bulb: 10 × 120 = 1200 − 100 = 1100 taxable, 18% = 198 → 1298
    assert (first["description"], first["unit"], first["quantity"]) == ("LED Bulb", "pcs", "10")
    assert (first["taxable_amount"], first["tax_amount"], first["total"]) == (
        "1100.00",
        "198.00",
        "1298.00",
    )
    assert (second["tax_rate"], second["total"]) == ("0.00", "50.00")
    assert (sale["subtotal"], sale["discount_total"], sale["tax_total"], sale["total"]) == (
        "1250.00",
        "100.00",
        "198.00",
        "1348.00",
    )
    assert (sale["payment_status"], sale["amount_paid"], sale["balance_due"]) == (
        "UNPAID",
        "0.00",
        "1348.00",
    )


def test_line_values_override_product_and_are_snapshotted(owner: TestClient) -> None:
    bulb = create_product(owner, name="LED Bulb", price="120", tax_rate=18)
    sale = create_sale(
        owner,
        items=[
            {
                "product_id": bulb["id"],
                "description": "LED Bulb (special)",
                "quantity": "1.5",
                "unit_price": "100",
                "tax_rate": "5",
            }
        ],
    )
    line = sale["items"][0]
    assert (line["description"], line["quantity"], line["unit_price"], line["tax_rate"]) == (
        "LED Bulb (special)",
        "1.5",
        "100.00",
        "5.00",
    )

    # Changing the product later doesn't change the past sale.
    owner.patch(f"/api/v1/products/{bulb['id']}", json={"name": "Renamed", "price": 999})
    assert owner.get(f"{SALES}/{sale['id']}").json()["data"]["items"][0]["unit_price"] == "100.00"


def test_numbers_are_sequential_per_business(make_client: Callable[[], TestClient]) -> None:
    a, b = make_client(), make_client()
    owner_with_business(a, "a@example.com", "Shop A")
    owner_with_business(b, "b@example.com", "Shop B")
    assert [create_sale(a)["number"] for _ in range(3)] == [1, 2, 3]
    assert create_sale(b)["number"] == 1


@pytest.mark.parametrize(
    ("items", "field"),
    [
        ([], "items"),
        ([{"quantity": 1, "unit_price": 10}], "items.0"),  # ad-hoc line without description
        ([{"description": "X", "quantity": 1}], "items.0"),  # ad-hoc line without price
        ([{"description": "X", "quantity": 0, "unit_price": 10}], "items.0.quantity"),
        ([{"description": "X", "quantity": 1, "unit_price": "1.001"}], "items.0.unit_price"),
        (
            [{"description": "X", "quantity": 1, "unit_price": 10, "discount": 11}],
            "items.0.discount",
        ),
        (
            [{"product_id": "00000000-0000-0000-0000-000000000000", "quantity": 1}],
            "items.0.product_id",
        ),
    ],
)
def test_line_validation(owner: TestClient, items: list[dict[str, Any]], field: str) -> None:
    response = owner.post(SALES, json={"items": items})
    assert response.status_code == 422
    assert field in [d["field"] for d in response.json()["error"]["details"]]


def test_due_date_and_customer_validation(owner: TestClient) -> None:
    line = [{"description": "X", "quantity": 1, "unit_price": 10}]
    today = date.today()
    bad_due = owner.post(
        SALES,
        json={"items": line, "sale_date": str(today), "due_date": str(today - timedelta(days=1))},
    )
    assert bad_due.status_code == 422

    unknown = owner.post(
        SALES, json={"items": line, "customer_id": "00000000-0000-0000-0000-000000000000"}
    )
    assert unknown.json()["error"]["details"] == [
        {"field": "customer_id", "message": "Customer not found"}
    ]

    customer = create_customer(owner)
    owner.delete(f"/api/v1/customers/{customer['id']}")
    archived = owner.post(SALES, json={"items": line, "customer_id": customer["id"]})
    assert archived.status_code == 422
    assert "archived" in archived.json()["error"]["details"][0]["message"]


def test_edit_replaces_lines_and_totals(owner: TestClient) -> None:
    sale = create_sale(
        owner,
        items=[
            {"description": "A", "quantity": 1, "unit_price": 100},
            {"description": "B", "quantity": 1, "unit_price": 50},
        ],
    )

    response = owner.put(
        f"{SALES}/{sale['id']}",
        json={
            "items": [{"description": "C", "quantity": 2, "unit_price": 30}],
            "notes": "Corrected",
        },
    )

    assert response.status_code == 200
    updated = response.json()["data"]
    assert [i["description"] for i in updated["items"]] == ["C"]
    assert (updated["total"], updated["number"], updated["notes"]) == (
        "60.00",
        sale["number"],
        "Corrected",
    )
    assert updated["sale_date"] == sale["sale_date"]  # kept when not sent


def test_paid_or_cancelled_sales_are_locked(owner: TestClient) -> None:
    sale = create_sale(owner)
    _pay(owner, sale["id"], 40)

    detail = owner.get(f"{SALES}/{sale['id']}").json()["data"]
    assert (detail["payment_status"], detail["balance_due"]) == ("PARTIAL", "60.00")
    for response in (
        owner.put(
            f"{SALES}/{sale['id']}",
            json={"items": [{"description": "X", "quantity": 1, "unit_price": 1}]},
        ),
        owner.post(f"{SALES}/{sale['id']}/cancel", json={"reason": "Mistake"}),
    ):
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "SALE_HAS_PAYMENTS"


def test_cancel(owner: TestClient) -> None:
    sale = create_sale(owner)
    assert owner.post(f"{SALES}/{sale['id']}/cancel", json={"reason": "  "}).status_code == 422

    cancelled = owner.post(
        f"{SALES}/{sale['id']}/cancel", json={"reason": "Customer returned goods"}
    ).json()["data"]
    assert (cancelled["status"], cancelled["cancel_reason"], cancelled["balance_due"]) == (
        "CANCELLED",
        "Customer returned goods",
        "0.00",
    )

    edit = owner.put(
        f"{SALES}/{sale['id']}",
        json={"items": [{"description": "X", "quantity": 1, "unit_price": 1}]},
    )
    assert edit.json()["error"]["code"] == "SALE_CANCELLED"
    assert owner.get(SALES).json()["pagination"]["total"] == 0
    assert owner.get(SALES, params={"status": "cancelled"}).json()["pagination"]["total"] == 1


def test_list_filters_and_summary(owner: TestClient) -> None:
    ravi = create_customer(owner, name="Ravi Kumar")
    asha = create_customer(owner, name="Asha Traders", phone="9876500000")
    today = date.today()
    s1 = create_sale(
        owner,
        customer_id=ravi["id"],
        sale_date=str(today - timedelta(days=40)),
        items=[{"description": "A", "quantity": 1, "unit_price": 1000}],
    )
    s2 = create_sale(
        owner,
        customer_id=asha["id"],
        sale_date=str(today),
        items=[{"description": "B", "quantity": 1, "unit_price": 200, "tax_rate": 18}],
    )
    s3 = create_sale(
        owner, sale_date=str(today), items=[{"description": "C", "quantity": 1, "unit_price": 50}]
    )
    _pay(owner, s3["id"], 50)

    def numbers(**params: object) -> list[int]:
        return [s["number"] for s in owner.get(SALES, params=params).json()["data"]]

    assert numbers() == [s3["number"], s2["number"], s1["number"]]  # newest first
    assert numbers(q="asha") == [s2["number"]]
    assert numbers(q=s1["display_number"].lower()) == [s1["number"]]
    assert numbers(customer_id=ravi["id"]) == [s1["number"]]
    assert numbers(payment="paid") == [s3["number"]]
    assert numbers(payment="due", sort="total") == [s2["number"], s1["number"]]
    assert numbers(date_from=str(today - timedelta(days=7))) == [s3["number"], s2["number"]]

    month = owner.get(
        f"{SALES}/summary", params={"date_from": str(today - timedelta(days=7))}
    ).json()["data"]
    assert month == {
        "count": 2,
        "total_sales": "286.00",
        "total_tax": "36.00",
        "amount_paid": "50.00",
        "outstanding": "236.00",
        "overdue": "0.00",
        "overdue_count": 0,
    }
    ravi_summary = owner.get(f"{SALES}/summary", params={"customer_id": ravi["id"]}).json()["data"]
    assert (ravi_summary["count"], ravi_summary["outstanding"]) == (1, "1000.00")


def test_activity_is_recorded(owner: TestClient) -> None:
    sale = create_sale(owner)
    owner.put(
        f"{SALES}/{sale['id']}",
        json={"items": [{"description": "X", "quantity": 2, "unit_price": 100}]},
    )
    owner.post(f"{SALES}/{sale['id']}/cancel", json={"reason": "Duplicate entry"})
    actions = [e["action"] for e in owner.get(f"{SALES}/{sale['id']}/activity").json()["data"]]
    assert actions == ["sale.cancelled", "sale.updated", "sale.created"]


def test_staff_can_sell_but_not_cancel(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")

    sale = create_sale(staff)
    assert (
        staff.put(
            f"{SALES}/{sale['id']}",
            json={"items": [{"description": "Y", "quantity": 1, "unit_price": 5}]},
        ).status_code
        == 200
    )
    assert (
        staff.post(f"{SALES}/{sale['id']}/cancel", json={"reason": "Oops sorry"}).status_code == 403
    )
    assert (
        owner.post(f"{SALES}/{sale['id']}/cancel", json={"reason": "Oops sorry"}).status_code == 200
    )
