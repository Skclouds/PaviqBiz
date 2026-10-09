from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from tests.helpers import create_product, join_as_staff, owner_with_business

PRODUCTS = "/api/v1/products"


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def test_create_product_with_defaults(owner: TestClient) -> None:
    product = create_product(owner, name="  LED   Bulb ", price=120)
    assert product["name"] == "LED Bulb"
    assert product["kind"] == "PRODUCT"
    assert product["unit"] == "pcs"
    assert product["price"] == "120.00"  # money is always a 2-decimal string
    assert product["tax_rate"] == "0.00"


def test_service_with_gst_and_hsn(owner: TestClient) -> None:
    product = create_product(
        owner,
        name="Wiring labour",
        kind="SERVICE",
        unit="hr",
        price="350.5",
        tax_rate=18,
        hsn_code="998719",
    )
    assert (product["kind"], product["unit"], product["price"], product["tax_rate"]) == (
        "SERVICE",
        "hr",
        "350.50",
        "18.00",
    )


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"name": "Bulb", "price": "-1"}, "price"),
        ({"name": "Bulb", "price": "1.999"}, "price"),
        ({"name": "Bulb", "price": 10, "tax_rate": 101}, "tax_rate"),
        ({"name": "Bulb", "price": 10, "hsn_code": "12"}, "hsn_code"),
        ({"name": "Bulb", "price": 10, "kind": "GIFT"}, "kind"),
        ({"name": "B", "price": 10}, "name"),
    ],
)
def test_validation(owner: TestClient, payload: dict[str, object], field: str) -> None:
    response = owner.post(PRODUCTS, json=payload)
    assert response.status_code == 422
    assert [d["field"] for d in response.json()["error"]["details"]] == [field]


def test_sku_is_unique_case_insensitively_among_active(owner: TestClient) -> None:
    first = create_product(owner, sku="LED-9W")
    duplicate = owner.post(PRODUCTS, json={"name": "Other", "price": 1, "sku": "led-9w"})
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["details"]["product_id"] == first["id"]

    owner.delete(f"{PRODUCTS}/{first['id']}")
    assert (
        owner.post(PRODUCTS, json={"name": "Other", "price": 1, "sku": "led-9w"}).status_code == 201
    )
    assert owner.post(f"{PRODUCTS}/{first['id']}/restore").status_code == 409


def test_update_ignores_null_for_required_fields(owner: TestClient) -> None:
    product = create_product(owner, sku="X1", description="Warm white")
    response = owner.patch(
        f"{PRODUCTS}/{product['id']}",
        json={"price": None, "unit": "", "description": "", "tax_rate": "12"},
    )
    assert response.status_code == 200
    updated = response.json()["data"]
    assert updated["price"] == "120.00" and updated["unit"] == "pcs"  # unchanged
    assert updated["description"] is None and updated["tax_rate"] == "12.00"


def test_search_filter_and_sort(owner: TestClient) -> None:
    create_product(owner, name="Ceiling Fan", price=1800, sku="FAN-1")
    create_product(owner, name="Bulb", price=120)
    create_product(owner, name="Installation", kind="SERVICE", price=500)

    def names(**params: object) -> list[str]:
        return [p["name"] for p in owner.get(PRODUCTS, params=params).json()["data"]]

    assert names() == ["Bulb", "Ceiling Fan", "Installation"]
    assert names(q="fan-1") == ["Ceiling Fan"]
    assert names(kind="SERVICE") == ["Installation"]
    assert names(sort="-price") == ["Ceiling Fan", "Installation", "Bulb"]


def test_staff_can_view_but_not_manage(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    product = create_product(owner)
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")

    assert staff.get(PRODUCTS).status_code == 200
    for response in (
        staff.post(PRODUCTS, json={"name": "Free stuff", "price": 0}),
        staff.patch(f"{PRODUCTS}/{product['id']}", json={"price": 1}),
        staff.delete(f"{PRODUCTS}/{product['id']}"),
    ):
        assert response.status_code == 403
