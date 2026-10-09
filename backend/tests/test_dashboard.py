from collections.abc import Callable
from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.utils.money import business_today
from app.utils.periods import PeriodKey, resolve_period
from tests.helpers import create_customer, create_product, join_as_staff, owner_with_business

DASHBOARD = "/api/v1/dashboard"
SALES = "/api/v1/sales"


def dashboard(client: TestClient, **params: Any) -> dict[str, Any]:
    response = client.get(DASHBOARD, params=params)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def sale(client: TestClient, amount: str, *, on: date | None = None, **fields: Any) -> str:
    body: dict[str, Any] = {
        "items": [{"description": "Wiring work", "unit_price": amount, "quantity": 1}],
        **fields,
    }
    if on:
        body["sale_date"] = on.isoformat()
    response = client.post(SALES, json=body)
    assert response.status_code == 201, response.text
    sale_id: str = response.json()["data"]["id"]
    return sale_id


def pay(client: TestClient, sale_id: str, amount: str, method: str = "UPI", **fields: Any) -> None:
    response = client.post(
        f"{SALES}/{sale_id}/payments", json={"amount": amount, "method": method, **fields}
    )
    assert response.status_code == 201, response.text


def expense(client: TestClient, category: str, amount: str, *, on: date | None = None) -> None:
    categories = client.get("/api/v1/expense-categories").json()["data"]
    body: dict[str, Any] = {
        "category_id": next(c["id"] for c in categories if c["name"] == category),
        "amount": amount,
    }
    if on:
        body["expense_date"] = on.isoformat()
    assert client.post("/api/v1/expenses", json=body).status_code == 201


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def test_new_business_shows_zeros(owner: TestClient) -> None:
    data = dashboard(owner)
    today = business_today()
    assert data["period"]["key"] == "month"
    assert data["period"]["date_from"] == today.replace(day=1).isoformat()
    assert data["sales"] == {
        "total": "0.00",
        "count": 0,
        "average": "0.00",
        "previous_total": "0.00",
        "previous_count": 0,
    }
    assert data["cash_flow"]["net"] == "0.00"
    assert data["dues"]["top_customers"] == []
    assert data["top_products"] == []
    assert data["inventory"] == {"tracked": 0, "low_stock": 0, "out_of_stock": 0}
    # One point per day so far this month, all zero.
    assert len(data["trend"]) == today.day
    assert data["trend"][-1] == {
        "start": today.isoformat(),
        "sales": "0.00",
        "received": "0.00",
        "expenses": "0.00",
    }


def test_owner_sees_every_module(owner: TestClient) -> None:
    today = business_today()
    last_month = resolve_period(PeriodKey.MONTH, today).previous_from
    ravi = create_customer(owner, name="Ravi Kumar")
    meena = create_customer(owner, name="Meena Stores")
    bulb = create_product(owner, name="LED Bulb", price="100", tax_rate="18")

    # This month: 118 (bulb incl. GST) + 500 + 300 walk-in; one cancelled sale is ignored.
    bulb_sale = owner.post(
        SALES,
        json={"customer_id": ravi["id"], "items": [{"product_id": bulb["id"], "quantity": 1}]},
    ).json()["data"]["id"]
    big = sale(owner, "500", customer_id=meena["id"])
    sale(owner, "300")  # walk-in
    cancelled = sale(owner, "9999")
    owner.post(f"{SALES}/{cancelled}/cancel", json={"reason": "Mistake"})
    pay(owner, bulb_sale, "118", "CASH")
    pay(owner, big, "200")
    # Last month: an overdue, unpaid sale for Ravi, plus a payment that counts last month.
    old = sale(
        owner, "1000", on=last_month, customer_id=ravi["id"], due_date=last_month.isoformat()
    )
    pay(owner, old, "100", payment_date=last_month.isoformat())
    expense(owner, "Rent", "400")
    expense(owner, "Electricity & utilities", "50")
    expense(owner, "Rent", "999", on=last_month)

    data = dashboard(owner)
    assert data["sales"] == {
        "total": "918.00",
        "count": 3,
        "average": "306.00",
        "previous_total": "1000.00",
        "previous_count": 1,
    }
    payments = data["payments"]
    assert (payments["received"], payments["count"], payments["previous_received"]) == (
        "318.00",
        2,
        "100.00",
    )
    assert payments["by_method"] == [
        {"method": "UPI", "total": "200.00"},
        {"method": "CASH", "total": "118.00"},
    ]
    assert data["expenses"]["total"] == "450.00"
    assert [c["name"] for c in data["expenses"]["top_categories"]] == [
        "Rent",
        "Electricity & utilities",
    ]
    assert data["cash_flow"] == {
        "cash_in": "318.00",
        "cash_out": "450.00",
        "expenses": "450.00",
        "paid_to_suppliers": "0.00",
        "net": "-132.00",
        "previous_net": "-899.00",
    }

    dues = data["dues"]
    assert (dues["outstanding"], dues["overdue"], dues["overdue_count"]) == ("1500.00", "900.00", 1)
    assert [(c["name"], c["outstanding"], c["overdue"]) for c in dues["top_customers"]] == [
        ("Ravi Kumar", "900.00", "900.00"),
        ("Meena Stores", "300.00", "0.00"),
        ("Walk-in customers", "300.00", "0.00"),
    ]
    assert data["payables"] == {
        "owed": "0.00",
        "overdue": "0.00",
        "overdue_count": 0,
        "top_suppliers": [],
    }
    assert data["customers"] == {"total_active": 2, "new_in_period": 2}
    # Revenue before GST; typed-in items grouped by their text.
    assert [(p["name"], p["quantity"], p["revenue"]) for p in data["top_products"]] == [
        ("Wiring work", "2", "800.00"),
        ("LED Bulb", "1", "100.00"),
    ]
    assert data["trend"][-1] == {
        "start": today.isoformat(),
        "sales": "918.00",
        "received": "318.00",
        "expenses": "450.00",
    }


def test_last_month_and_financial_year(owner: TestClient) -> None:
    last_month = resolve_period(PeriodKey.MONTH, business_today()).previous_from
    sale(owner, "1000", on=last_month)
    lm = dashboard(owner, period="last_month")
    assert (lm["period"]["date_from"], lm["sales"]["total"]) == (
        last_month.isoformat(),
        "1000.00",
    )
    year = dashboard(owner, period="year")
    assert year["period"]["bucket"] == "month"
    assert all(point["start"].endswith("-01") for point in year["trend"])
    assert owner.get(DASHBOARD, params={"period": "decade"}).status_code == 422


def test_staff_dont_see_business_expenses(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    expense(owner, "Salaries & wages", "25000")
    sale(staff, "500")

    data = dashboard(staff)
    assert data["expenses"] is None
    assert data["cash_flow"] is None
    assert data["payables"] is None  # supplier money is owner-only
    assert data["sales"]["total"] == "500.00"
    assert data["inventory"] is not None
    assert {point["expenses"] for point in data["trend"]} == {None}
