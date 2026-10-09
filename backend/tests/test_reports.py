import csv
import io
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.utils.money import business_today
from tests.helpers import create_customer, create_product, join_as_staff, owner_with_business

REPORTS = "/api/v1/reports"
SALES = "/api/v1/sales"
TODAY = business_today()


def ago(days: int) -> date:
    return TODAY - timedelta(days=days)


def report(client: TestClient, kind: str, **params: Any) -> dict[str, Any]:
    response = client.get(f"{REPORTS}/{kind}", params=params)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def rows(data: dict[str, Any], *keys: str) -> list[tuple[Any, ...]]:
    return [tuple(r[k] for k in keys) for r in data["rows"]]


def sale(client: TestClient, amount: str, *, on: date, **fields: Any) -> str:
    body: dict[str, Any] = {
        "sale_date": on.isoformat(),
        "items": [{"description": "Wiring work", "unit_price": amount, "quantity": 1}],
        **fields,
    }
    response = client.post(SALES, json=body)
    assert response.status_code == 201, response.text
    sale_id: str = response.json()["data"]["id"]
    return sale_id


def pay(client: TestClient, sale_id: str, amount: str, method: str, on: date) -> None:
    response = client.post(
        f"{SALES}/{sale_id}/payments",
        json={"amount": amount, "method": method, "payment_date": on.isoformat()},
    )
    assert response.status_code == 201, response.text


def expense(client: TestClient, category: str, amount: str, on: date, gst: str = "0") -> None:
    categories = client.get("/api/v1/expense-categories").json()["data"]
    body = {
        "category_id": next(c["id"] for c in categories if c["name"] == category),
        "amount": amount,
        "gst_amount": gst,
        "expense_date": on.isoformat(),
    }
    assert client.post("/api/v1/expenses", json=body).status_code == 201


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


@pytest.fixture
def books(owner: TestClient) -> TestClient:
    """A small set of transactions over the last ~100 days."""
    ravi = create_customer(owner, name="Ravi Kumar")
    bulb = create_product(owner, name="LED Bulb", price="100", tax_rate="18")
    fan = create_product(owner, name="Ceiling Fan", price="1000", tax_rate="28", unit="pcs")

    s1 = owner.post(
        SALES,
        json={
            "sale_date": ago(5).isoformat(),
            "customer_id": ravi["id"],
            "items": [
                {"product_id": bulb["id"], "quantity": 3},  # 300 + 54 GST
                {"product_id": fan["id"], "quantity": 1, "discount": "100"},  # 900 + 252 GST
            ],
        },
    ).json()["data"]["id"]
    s2 = sale(owner, "500", on=ago(5))  # walk-in, no GST
    sale(owner, "200", on=ago(1))
    cancelled = sale(owner, "9999", on=ago(1))
    owner.post(f"{SALES}/{cancelled}/cancel", json={"reason": "Mistake"})
    pay(owner, s1, "1000", "UPI", ago(4))
    pay(owner, s2, "500", "CASH", ago(5))
    expense(owner, "Rent", "10000", ago(3))
    expense(owner, "Electricity & utilities", "1180", ago(2), gst="180")
    return owner


def test_reports_are_for_owners(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    params = {"date_from": ago(30).isoformat(), "date_to": TODAY.isoformat()}
    for kind in ("summary", "sales", "payments", "expenses", "dues"):
        assert staff.get(f"{REPORTS}/{kind}", params=params).status_code == 403
        assert owner.get(f"{REPORTS}/{kind}", params=params).status_code == 200


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"date_from": "2026-05-10", "date_to": "2026-05-01"}, "date_to"),
        ({"date_from": "2020-01-01", "date_to": "2026-01-01", "group_by": "month"}, "date_from"),
        ({"date_from": "2026-01-01", "date_to": "2026-06-30", "group_by": "day"}, "group_by"),
    ],
)
def test_date_range_rules(owner: TestClient, params: dict[str, str], field: str) -> None:
    response = owner.get(f"{REPORTS}/sales", params=params)
    assert response.status_code == 422
    assert response.json()["error"]["details"][0]["field"] == field


def test_sales_report_groupings(books: TestClient) -> None:
    rng = {"date_from": ago(30).isoformat(), "date_to": TODAY.isoformat()}

    by_day = report(books, "sales", group_by="day", **rng)
    assert rows(by_day, "period", "sales", "taxable", "gst", "total", "due") == [
        (ago(5).isoformat(), 2, "1700.00", "306.00", "2006.00", "506.00"),
        (ago(1).isoformat(), 1, "200.00", "0.00", "200.00", "200.00"),
    ]
    assert by_day["totals"] == {
        "period": "Total",
        "sales": 3,
        "discount": "100.00",
        "taxable": "1900.00",
        "gst": "306.00",
        "total": "2206.00",
        "due": "706.00",
    }
    assert by_day["notes"][0].startswith("Completed sales only")

    by_customer = report(books, "sales", group_by="customer", **rng)
    assert rows(by_customer, "customer", "sales", "total") == [
        ("Ravi Kumar", 1, "1506.00"),
        ("Walk-in customers", 2, "700.00"),
    ]

    by_item = report(books, "sales", group_by="product", **rng)
    assert rows(by_item, "item", "quantity", "taxable", "gst") == [
        ("Ceiling Fan", "1", "900.00", "252.00"),
        ("Wiring work", "2", "700.00", "0.00"),
        ("LED Bulb", "3", "300.00", "54.00"),
    ]
    assert "quantity" not in by_item["totals"]  # mixed units can't be added up

    gst = report(books, "sales", group_by="gst_rate", **rng)
    assert rows(gst, "rate", "taxable", "cgst", "sgst", "gst") == [
        ("0", "700.00", "0.00", "0.00", "0.00"),
        ("18", "300.00", "27.00", "27.00", "54.00"),
        ("28", "900.00", "126.00", "126.00", "252.00"),
    ]

    by_month = report(
        books, "sales", group_by="month", date_from=ago(400).isoformat(), date_to=TODAY.isoformat()
    )
    assert by_month["columns"][0] == {
        "key": "period",
        "label": "Month",
        "type": "month",
        "summed": True,
    }
    assert sum(r["sales"] for r in by_month["rows"]) == 3


def test_payments_and_expenses_reports(books: TestClient) -> None:
    rng = {"date_from": ago(30).isoformat(), "date_to": TODAY.isoformat()}
    by_method = report(books, "payments", group_by="method", **rng)
    assert rows(by_method, "period", "payments", "amount") == [
        ("UPI", 1, "1000.00"),
        ("Cash", 1, "500.00"),
    ]
    assert by_method["totals"]["amount"] == "1500.00"
    by_customer = report(books, "payments", group_by="customer", **rng)
    assert [r["period"] for r in by_customer["rows"]] == ["Ravi Kumar", "Walk-in customers"]

    by_category = report(books, "expenses", **rng)
    assert by_category["group_by"] == "category"
    assert rows(by_category, "period", "amount", "gst") == [
        ("Rent", "10000.00", "0.00"),
        ("Electricity & utilities", "1180.00", "180.00"),
    ]
    assert by_category["totals"]["gst"] == "180.00"


def test_dues_ageing(owner: TestClient) -> None:
    ravi = create_customer(owner, name="Ravi Kumar", phone="9876543210")
    for amount, days_late in (("100", 10), ("200", 45), ("400", 100)):
        sale(
            owner,
            amount,
            on=ago(days_late),
            customer_id=ravi["id"],
            due_date=ago(days_late).isoformat(),
        )
    sale(owner, "50", on=TODAY, customer_id=ravi["id"])  # no due date: not yet due
    paid = sale(owner, "999", on=ago(200), due_date=ago(200).isoformat())
    pay(owner, paid, "999", "CASH", ago(200))  # fully paid: not a due

    dues = report(owner, "dues")
    assert (dues["date_from"], dues["totals"]["outstanding"]) == (None, "750.00")
    assert rows(
        dues,
        "customer",
        "phone",
        "sales",
        "outstanding",
        "not_due",
        "d1_30",
        "d31_60",
        "d61_90",
        "d90",
    ) == [
        ("Ravi Kumar", "+919876543210", 4, "750.00", "50.00", "100.00", "200.00", "0.00", "400.00")
    ]


def test_business_summary(books: TestClient) -> None:
    data = report(books, "summary", date_from=ago(30).isoformat(), date_to=TODAY.isoformat())
    assert data["totals"] is None
    lines = {r["item"]: r["amount"] for r in data["rows"]}
    assert lines["Gross sales (3 completed)"] == "2000.00"
    assert lines["Discounts given"] == "-100.00"
    assert lines["Total billed (incl. GST)"] == "2206.00"
    assert lines["Cancelled sales (1 sale, not counted above)"] == "9999.00"
    assert lines["Money received (2 payments)"] == "1500.00"
    assert lines["Expenses paid (2)"] == "11180.00"
    assert lines["Net cash flow"] == "-9680.00"
    assert lines["Net GST (output − input)"] == "126.00"


def test_csv_export(owner: TestClient) -> None:
    villain = create_customer(owner, name="=HYPERLINK(evil)")
    sale(owner, "100", on=ago(1), customer_id=villain["id"])
    response = owner.get(
        f"{REPORTS}/sales",
        params={
            "date_from": ago(7).isoformat(),
            "date_to": TODAY.isoformat(),
            "group_by": "customer",
            "format": "csv",
        },
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    filename = f"paviqbiz-sales-by-customer-{ago(7).isoformat()}-to-{TODAY.isoformat()}.csv"
    assert response.headers["content-disposition"] == f'attachment; filename="{filename}"'
    text = response.content.decode("utf-8")
    assert text.startswith("\ufeffSales by customer")
    table = list(csv.reader(io.StringIO(text.removeprefix("\ufeff"))))
    header_at = table.index(
        ["Customer", "Sales", "Discount", "Taxable value", "GST", "Total", "Still due"]
    )
    assert table[header_at + 1][:2] == ["'=HYPERLINK(evil)", "1"]  # neutralised formula
    assert table[header_at + 2][0] == "Total"
