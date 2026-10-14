"""POST /sales/preview (Mobile M2): the server works out totals and GST; nothing is saved."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from tests.helpers import create_customer, create_product, owner_with_business

SALES = "/api/v1/sales"


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    response = client.patch("/api/v1/organizations/current", json={"state": "Maharashtra"})
    assert response.status_code == 200, response.text
    return client


def test_preview_matches_what_is_saved(owner: TestClient) -> None:
    product = create_product(owner, name="LED Bulb", price="100.00", tax_rate=18)
    payload = {
        "items": [
            {"product_id": product["id"], "quantity": "3", "discount": "10"},
            {"description": "Fitting charge", "quantity": "1", "unit_price": "50", "tax_rate": 18},
        ]
    }
    preview = owner.post(f"{SALES}/preview", json=payload)
    assert preview.status_code == 200, preview.text
    p = preview.json()["data"]
    assert (p["supply_type"], p["place_of_supply"]) == ("INTRA", "27")
    assert [i["description"] for i in p["items"]] == ["LED Bulb", "Fitting charge"]
    assert (p["subtotal"], p["discount_total"], p["tax_total"], p["total"]) == (
        "350.00",
        "10.00",
        "61.20",
        "401.20",
    )
    assert (p["cgst_total"], p["sgst_total"], p["igst_total"]) == ("30.60", "30.60", "0.00")

    saved = owner.post(SALES, json=payload).json()["data"]
    for key in ("subtotal", "discount_total", "tax_total", "total", "cgst_total", "sgst_total"):
        assert saved[key] == p[key], key


def test_inter_state_customer_gets_igst(owner: TestClient) -> None:
    customer = create_customer(owner, name="Gujarat Traders", state="Gujarat")
    product = create_product(owner, name="Cable", price="200", tax_rate=18)
    p = owner.post(
        f"{SALES}/preview",
        json={
            "customer_id": customer["id"],
            "items": [{"product_id": product["id"], "quantity": "1"}],
        },
    ).json()["data"]
    assert (p["supply_type"], p["place_of_supply"]) == ("INTER", "24")
    assert (p["igst_total"], p["cgst_total"], p["total"]) == ("36.00", "0.00", "236.00")


def test_preview_saves_nothing(owner: TestClient) -> None:
    product = create_product(
        owner, name="Rice 25kg", price="1200", track_stock=True, opening_stock="10"
    )
    payload = {"items": [{"product_id": product["id"], "quantity": "4"}]}
    for _ in range(3):
        assert owner.post(f"{SALES}/preview", json=payload).status_code == 200

    assert owner.get(SALES).json()["pagination"]["total"] == 0
    assert owner.get(f"/api/v1/products/{product['id']}").json()["data"]["stock_quantity"] == "10"
    first = owner.post(SALES, json=payload).json()["data"]
    assert first["number"] == 1  # previews never used a number


def test_preview_validates_like_create(owner: TestClient) -> None:
    bad = owner.post(f"{SALES}/preview", json={"items": [{"quantity": "1"}]})
    assert bad.status_code == 422
    empty = owner.post(f"{SALES}/preview", json={"items": []})
    assert empty.status_code == 422


def test_preview_cannot_use_another_businesss_customer_or_product(
    owner: TestClient, make_client: Callable[[], TestClient]
) -> None:
    other = make_client()
    owner_with_business(other, "other@example.com", "Other Business")
    their_product = create_product(other, name="Secret item", price="999")
    their_customer = create_customer(other, name="Their Customer")

    response = owner.post(
        f"{SALES}/preview",
        json={
            "customer_id": their_customer["id"],
            "items": [{"product_id": their_product["id"], "quantity": "1"}],
        },
    )
    assert response.status_code == 422
    fields = {d["field"] for d in response.json()["error"]["details"]}
    assert "customer_id" in fields
    assert "Secret item" not in response.text


def test_preview_needs_permission_to_create_sales(client: TestClient) -> None:
    assert client.post(f"{SALES}/preview", json={"items": []}).status_code == 401
