from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from tests.helpers import add_member, create_customer, me, owner_with_business, signup

CUSTOMERS = "/api/v1/customers"


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def test_create_and_get_customer(owner: TestClient) -> None:
    customer = create_customer(
        owner,
        name="  Sharma   Traders ",
        phone="98765 43210",
        email="Accounts@Sharma.in",
        gstin="27aapfu0939f1zv",
        city="Pune",
        notes="Prefers UPI",
    )
    assert customer["name"] == "Sharma Traders"
    assert customer["phone"] == "+919876543210"
    assert customer["gstin"] == "27AAPFU0939F1ZV"
    assert customer["is_archived"] is False
    assert "organization_id" not in customer  # internal field never returned

    fetched = owner.get(f"{CUSTOMERS}/{customer['id']}").json()["data"]
    assert fetched == customer


def test_validation_errors(owner: TestClient) -> None:
    response = owner.post(CUSTOMERS, json={"name": "R", "phone": "call me", "gstin": "x"})
    assert response.status_code == 422
    fields = {d["field"] for d in response.json()["error"]["details"]}
    assert fields == {"name", "phone", "gstin"}


def test_unknown_customer_is_404(owner: TestClient) -> None:
    response = owner.get(f"{CUSTOMERS}/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "CUSTOMER_NOT_FOUND"


def test_duplicate_phone_is_rejected_with_link_to_existing(owner: TestClient) -> None:
    first = create_customer(owner, phone="9876543210")
    response = owner.post(CUSTOMERS, json={"name": "Someone Else", "phone": "+91 98765-43210"})

    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "CUSTOMER_PHONE_EXISTS"
    assert error["details"]["customer_id"] == first["id"]
    assert "Ravi Kumar" in error["message"]


def test_update_changes_only_sent_fields(owner: TestClient) -> None:
    customer = create_customer(owner, phone="9876543210", city="Pune", email="r@k.in")

    response = owner.patch(f"{CUSTOMERS}/{customer['id']}", json={"city": "Nagpur", "email": ""})

    assert response.status_code == 200
    updated = response.json()["data"]
    assert updated["city"] == "Nagpur"
    assert updated["email"] is None
    assert updated["phone"] == "+919876543210"
    assert owner.patch(f"{CUSTOMERS}/{customer['id']}", json={"name": None}).status_code == 422


def test_update_to_taken_phone_conflicts(owner: TestClient) -> None:
    create_customer(owner, name="First", phone="9876543210")
    second = create_customer(owner, name="Second", phone="9876500000")
    response = owner.patch(f"{CUSTOMERS}/{second['id']}", json={"phone": "98765 43210"})
    assert response.status_code == 409


def test_search_by_name_phone_and_email(owner: TestClient) -> None:
    create_customer(owner, name="Anand Electricals", phone="9822012345")
    create_customer(owner, name="Gupta Kirana", email="gupta@kirana.in")
    create_customer(owner, name="100% Pure Dairy")

    def names(q: str) -> list[str]:
        response = owner.get(CUSTOMERS, params={"q": q, "sort": "name"})
        assert response.status_code == 200
        return [c["name"] for c in response.json()["data"]]

    assert names("anand") == ["Anand Electricals"]
    assert names("98220 123") == ["Anand Electricals"]
    assert names("KIRANA.in") == ["Gupta Kirana"]
    assert names("100%") == ["100% Pure Dairy"]  # % is matched literally
    assert names("%") == ["100% Pure Dairy"]
    assert names("zzz") == []


def test_filters_sorting_and_pagination(owner: TestClient) -> None:
    for name, city in [("Chirag", "Pune"), ("Asha", "pune"), ("Bhavna", "Mumbai")]:
        create_customer(owner, name=name, city=city)

    pune = owner.get(CUSTOMERS, params={"city": "PUNE", "sort": "name"}).json()
    assert [c["name"] for c in pune["data"]] == ["Asha", "Chirag"]

    page1 = owner.get(CUSTOMERS, params={"sort": "name", "page_size": 2}).json()
    page2 = owner.get(CUSTOMERS, params={"sort": "name", "page_size": 2, "page": 2}).json()
    assert [c["name"] for c in page1["data"]] == ["Asha", "Bhavna"]
    assert [c["name"] for c in page2["data"]] == ["Chirag"]
    assert page1["pagination"] == {"page": 1, "page_size": 2, "total": 3, "total_pages": 2}

    newest_first = owner.get(CUSTOMERS).json()["data"]
    assert newest_first[0]["name"] == "Bhavna"

    assert owner.get(CUSTOMERS, params={"page_size": 500}).status_code == 422
    assert owner.get(CUSTOMERS, params={"sort": "password"}).status_code == 422

    facets = owner.get(f"{CUSTOMERS}/facets").json()["data"]
    assert facets["cities"] == ["Mumbai", "Pune"]
    assert facets["total_active"] == 3


def test_archive_and_restore(owner: TestClient) -> None:
    customer = create_customer(owner, phone="9876543210")
    url = f"{CUSTOMERS}/{customer['id']}"

    archived = owner.delete(url).json()["data"]
    assert archived["is_archived"] is True
    assert owner.get(CUSTOMERS).json()["pagination"]["total"] == 0
    assert owner.get(CUSTOMERS, params={"status": "archived"}).json()["pagination"]["total"] == 1
    assert owner.get(url).status_code == 200  # still viewable

    # The phone number is free again while archived...
    replacement = create_customer(owner, name="New Ravi", phone="9876543210")
    # ...so restoring the old record would create a duplicate.
    conflict = owner.post(f"{url}/restore")
    assert conflict.status_code == 409

    owner.delete(f"{CUSTOMERS}/{replacement['id']}")
    restored = owner.post(f"{url}/restore")
    assert restored.status_code == 200
    assert restored.json()["data"]["is_archived"] is False


def test_customer_activity_is_recorded_with_actor(owner: TestClient) -> None:
    customer = create_customer(owner, phone="9876543210")
    url = f"{CUSTOMERS}/{customer['id']}"
    owner.patch(url, json={"city": "Pune", "notes": "VIP"})
    owner.delete(url)

    entries = owner.get(f"{url}/activity").json()["data"]
    assert [e["action"] for e in entries] == [
        "customer.archived",
        "customer.updated",
        "customer.created",
    ]
    assert entries[1]["details"] == {"fields": ["city", "notes"]}  # names only, no values
    assert all(e["actor_name"] == "Test User" for e in entries)


def test_staff_can_manage_but_not_archive(make_client: Callable[[], TestClient]) -> None:
    owner_client = make_client()
    owner_with_business(owner_client, "boss@example.com")
    staff = make_client()
    signup(staff, "staff@example.com")
    add_member(owner_client, "staff@example.com")
    staff.post(
        "/api/v1/auth/switch-organization",
        json={"organization_id": me(owner_client)["organization"]["id"]},
    )

    customer = create_customer(staff)
    url = f"{CUSTOMERS}/{customer['id']}"
    assert staff.get(CUSTOMERS).status_code == 200
    assert staff.patch(url, json={"city": "Pune"}).status_code == 200

    for response in (staff.delete(url), staff.post(f"{url}/restore")):
        assert response.status_code == 403
    assert owner_client.delete(url).status_code == 200


def test_requires_login_and_business(make_client: Callable[[], TestClient]) -> None:
    anonymous = make_client()
    assert anonymous.get(CUSTOMERS).status_code == 401

    no_business = make_client()
    signup(no_business, "fresh@example.com")
    assert no_business.post(CUSTOMERS, json={"name": "Ravi"}).status_code == 403
