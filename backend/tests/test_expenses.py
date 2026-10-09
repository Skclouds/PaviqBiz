from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.models.expense import DEFAULT_EXPENSE_CATEGORIES
from app.utils.money import business_today
from tests.helpers import join_as_staff, owner_with_business

EXPENSES = "/api/v1/expenses"
CATEGORIES = "/api/v1/expense-categories"


def category_id(client: TestClient, name: str) -> str:
    categories = client.get(CATEGORIES).json()["data"]
    found: str = next(c["id"] for c in categories if c["name"] == name)
    return found


def add_expense(client: TestClient, category: str = "Rent", **fields: Any) -> dict[str, Any]:
    body = {"category_id": category_id(client, category), "amount": "1000", **fields}
    response = client.post(EXPENSES, json=body)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def test_new_business_gets_default_categories(owner: TestClient) -> None:
    names = [c["name"] for c in owner.get(CATEGORIES).json()["data"]]
    assert sorted(names, key=str.lower) == sorted(DEFAULT_EXPENSE_CATEGORIES, key=str.lower)


def test_add_expense(owner: TestClient) -> None:
    expense = add_expense(
        owner,
        "Electricity & utilities",
        amount="2360.50",
        gst_amount="360",
        payee="  MSEDCL ",
        payment_method="UPI",
        reference="BILL-0925",
    )
    assert expense["category"]["name"] == "Electricity & utilities"
    assert (expense["amount"], expense["gst_amount"], expense["payee"]) == (
        "2360.50",
        "360.00",
        "MSEDCL",
    )
    assert expense["expense_date"] == str(business_today())
    assert expense["payment_method"] == "UPI"


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"amount": "0"}, "amount"),
        ({"amount": "10.001"}, "amount"),
        ({"amount": "100", "gst_amount": "101"}, ""),  # model-level rule
        ({"amount": "100", "payment_method": "BARTER"}, "payment_method"),
    ],
)
def test_validation(owner: TestClient, body: dict[str, Any], field: str) -> None:
    response = owner.post(EXPENSES, json={"category_id": category_id(owner, "Rent"), **body})
    assert response.status_code == 422
    assert field in [d["field"] for d in response.json()["error"]["details"]]


def test_date_and_category_rules(owner: TestClient) -> None:
    rent = category_id(owner, "Rent")
    future = owner.post(
        EXPENSES,
        json={
            "category_id": rent,
            "amount": 1,
            "expense_date": str(business_today() + timedelta(days=1)),
        },
    )
    assert future.json()["error"]["details"] == [
        {"field": "expense_date", "message": "Can't be in the future"}
    ]
    unknown = owner.post(
        EXPENSES, json={"category_id": "00000000-0000-0000-0000-000000000000", "amount": 1}
    )
    assert unknown.json()["error"]["details"] == [
        {"field": "category_id", "message": "Category not found"}
    ]

    owner.delete(f"{CATEGORIES}/{rent}")
    archived = owner.post(EXPENSES, json={"category_id": rent, "amount": 1})
    assert archived.json()["error"]["details"][0]["message"] == "This category is archived"


def test_update_and_delete(owner: TestClient) -> None:
    expense = add_expense(owner, amount="500")
    url = f"{EXPENSES}/{expense['id']}"

    updated = owner.patch(
        url,
        json={"amount": "550", "category_id": category_id(owner, "Marketing"), "notes": "Flyers"},
    )
    assert updated.status_code == 200
    body = updated.json()["data"]
    assert (body["amount"], body["category"]["name"], body["notes"]) == (
        "550.00",
        "Marketing",
        "Flyers",
    )
    assert owner.patch(url, json={"gst_amount": "600"}).status_code == 422
    assert (
        owner.patch(url, json={"amount": None}).json()["data"]["amount"] == "550.00"
    )  # null = unchanged

    assert owner.delete(url).status_code == 200
    assert owner.get(url).status_code == 404
    assert owner.get(EXPENSES).json()["pagination"]["total"] == 0


def test_list_filters_and_summary(owner: TestClient) -> None:
    today = business_today()
    add_expense(owner, "Rent", amount="15000", payment_method="BANK_TRANSFER", payee="Landlord")
    add_expense(owner, "Transport & fuel", amount="800", gst_amount="0", payee="HP Petrol")
    add_expense(owner, "Transport & fuel", amount="1200", payee="Porter delivery")
    add_expense(
        owner, "Office supplies", amount="300", expense_date=str(today - timedelta(days=45))
    )

    def amounts(**params: Any) -> list[str]:
        return [e["amount"] for e in owner.get(EXPENSES, params=params).json()["data"]]

    assert amounts(sort="-amount") == ["15000.00", "1200.00", "800.00", "300.00"]
    assert amounts(q="petrol") == ["800.00"]
    assert amounts(category_id=category_id(owner, "Transport & fuel"), sort="amount") == [
        "800.00",
        "1200.00",
    ]
    assert amounts(payment_method="BANK_TRANSFER") == ["15000.00"]
    assert amounts(date_from=str(today - timedelta(days=30)), sort="amount") == [
        "800.00",
        "1200.00",
        "15000.00",
    ]

    summary = owner.get(
        f"{EXPENSES}/summary", params={"date_from": str(today - timedelta(days=30))}
    ).json()["data"]
    assert (summary["count"], summary["total"]) == (3, "17000.00")
    assert [(c["name"], c["total"], c["count"]) for c in summary["by_category"]] == [
        ("Rent", "15000.00", 1),
        ("Transport & fuel", "2000.00", 2),
    ]
    assert summary["by_method"][0] == {"method": "BANK_TRANSFER", "count": 1, "total": "15000.00"}


def test_categories_management(owner: TestClient) -> None:
    created = owner.post(CATEGORIES, json={"name": "  Packaging  "})
    assert created.status_code == 201
    cat = created.json()["data"]
    assert cat["name"] == "Packaging"
    assert (
        owner.post(CATEGORIES, json={"name": "packaging"}).json()["error"]["code"]
        == "CATEGORY_EXISTS"
    )
    assert owner.patch(f"{CATEGORIES}/{cat['id']}", json={"name": "rent"}).status_code == 409

    renamed = owner.patch(f"{CATEGORIES}/{cat['id']}", json={"name": "Packing material"}).json()[
        "data"
    ]
    assert renamed["name"] == "Packing material"

    expense = add_expense(owner, "Packing material")
    owner.delete(f"{CATEGORIES}/{cat['id']}")
    names = [c["name"] for c in owner.get(CATEGORIES).json()["data"]]
    assert "Packing material" not in names
    all_names = [
        c["name"] for c in owner.get(CATEGORIES, params={"include_archived": True}).json()["data"]
    ]
    assert "Packing material" in all_names
    # Past expenses keep their (archived) category.
    assert (
        owner.get(f"{EXPENSES}/{expense['id']}").json()["data"]["category"]["is_archived"] is True
    )
    assert owner.post(f"{CATEGORIES}/{cat['id']}/restore").json()["data"]["is_archived"] is False


def test_staff_see_only_their_own_expenses(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")

    salaries = add_expense(owner, "Salaries & wages", amount="25000")
    tea = add_expense(staff, "Other", amount="120", payee="Tea stall")

    staff_view = staff.get(EXPENSES).json()
    assert [e["id"] for e in staff_view["data"]] == [tea["id"]]
    staff_summary = staff.get(f"{EXPENSES}/summary").json()["data"]
    assert (staff_summary["count"], staff_summary["total"]) == (1, "120.00")
    assert staff.get(f"{EXPENSES}/{salaries['id']}").status_code == 404

    # Staff can't edit or delete (even their own) or manage categories.
    assert staff.patch(f"{EXPENSES}/{tea['id']}", json={"amount": 1}).status_code == 403
    assert staff.delete(f"{EXPENSES}/{tea['id']}").status_code == 403
    assert staff.post(CATEGORIES, json={"name": "Snacks"}).status_code == 403

    # The owner sees everything.
    assert owner.get(EXPENSES).json()["pagination"]["total"] == 2


def test_expense_activity_is_recorded(owner: TestClient) -> None:
    expense = add_expense(owner)
    owner.patch(f"{EXPENSES}/{expense['id']}", json={"amount": 2})
    owner.delete(f"{EXPENSES}/{expense['id']}")
    actions = [
        e["action"] for e in owner.get("/api/v1/organizations/current/activity").json()["data"]
    ]
    assert actions[:3] == ["expense.deleted", "expense.updated", "expense.created"]
