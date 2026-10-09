import uuid
from collections.abc import Callable
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.inventory import InventoryTransaction
from app.models.product import Product
from tests.helpers import create_product, join_as_staff, owner_with_business

INVENTORY = "/api/v1/inventory"
SALES = "/api/v1/sales"


def stock(client: TestClient, product_id: str) -> str:
    value: str = client.get(f"/api/v1/products/{product_id}").json()["data"]["stock_quantity"]
    return value


def adjust(client: TestClient, product_id: str, mode: str, quantity: Any, **extra: Any) -> Any:
    return client.post(
        f"{INVENTORY}/{product_id}/adjust", json={"mode": mode, "quantity": quantity, **extra}
    )


def ledger(client: TestClient, product_id: str) -> list[tuple[str, str, str]]:
    rows = client.get(f"{INVENTORY}/{product_id}/transactions").json()["data"]
    return [(r["movement"], r["quantity"], r["balance_after"]) for r in reversed(rows)]


def sell(client: TestClient, product_id: str, quantity: Any) -> dict[str, Any]:
    response = client.post(
        SALES, json={"items": [{"product_id": product_id, "quantity": quantity}]}
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def assert_ledger_matches(db: Session, product_id: str) -> None:
    """The core invariant: stock_quantity == sum of the product's ledger entries."""
    pid = uuid.UUID(product_id)
    total = db.scalar(
        select(func.coalesce(func.sum(InventoryTransaction.quantity), 0)).where(
            InventoryTransaction.product_id == pid
        )
    )
    product = db.get(Product, pid)
    assert product is not None
    db.refresh(product)
    assert product.stock_quantity == Decimal(total or 0)


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def test_tracked_product_with_opening_stock(owner: TestClient, db_session: Session) -> None:
    bulb = create_product(owner, track_stock=True, opening_stock="25", reorder_level="5")
    assert (bulb["track_stock"], bulb["stock_quantity"], bulb["reorder_level"]) == (True, "25", "5")
    assert (bulb["is_low_stock"], bulb["is_out_of_stock"]) == (False, False)
    assert ledger(owner, bulb["id"]) == [("OPENING", "25", "25")]
    assert_ledger_matches(db_session, bulb["id"])

    untracked = create_product(owner, name="Loose wire", opening_stock="99")
    assert (untracked["track_stock"], untracked["stock_quantity"]) == (False, "0")


def test_services_cannot_track_stock(owner: TestClient) -> None:
    response = owner.post(
        "/api/v1/products",
        json={"name": "Repair", "kind": "SERVICE", "price": 100, "track_stock": True},
    )
    assert response.status_code == 422
    tracked = create_product(owner, track_stock=True)
    to_service = owner.patch(f"/api/v1/products/{tracked['id']}", json={"kind": "SERVICE"})
    assert to_service.json()["error"]["details"] == [
        {"field": "track_stock", "message": "Services don't have stock"}
    ]


def test_receive_remove_and_count(owner: TestClient, db_session: Session) -> None:
    product = create_product(owner, track_stock=True, opening_stock="10", unit="box")
    pid = product["id"]

    received = adjust(owner, pid, "add", "5.5", reason="Supplier delivery #4411")
    assert received.status_code == 200
    assert received.json()["data"]["product"]["stock_quantity"] == "15.5"
    assert (
        adjust(owner, pid, "remove", 2, reason="Damaged").json()["data"]["product"][
            "stock_quantity"
        ]
        == "13.5"
    )
    counted = adjust(owner, pid, "set", 12).json()["data"]
    assert (counted["product"]["stock_quantity"], counted["transaction"]["quantity"]) == (
        "12",
        "-1.5",
    )
    same = adjust(owner, pid, "set", 12).json()
    assert (same["data"]["transaction"], same["message"]) == (None, "Stock already matches")

    assert ledger(owner, pid) == [
        ("OPENING", "10", "10"),
        ("RECEIVED", "5.5", "15.5"),
        ("ADJUSTMENT", "-2", "13.5"),
        ("ADJUSTMENT", "-1.5", "12"),
    ]
    history = owner.get(f"{INVENTORY}/{pid}/transactions").json()["data"]
    assert history[-2]["reason"] == "Supplier delivery #4411"
    assert history[0]["created_by_name"] == "Test User"
    assert_ledger_matches(db_session, pid)


@pytest.mark.parametrize(
    ("mode", "quantity"), [("add", 0), ("remove", 0), ("add", "-3"), ("add", "1.0001"), ("swap", 1)]
)
def test_adjust_validation(owner: TestClient, mode: str, quantity: Any) -> None:
    product = create_product(owner, track_stock=True)
    assert adjust(owner, product["id"], mode, quantity).status_code == 422


def test_untracked_products_cannot_be_adjusted(owner: TestClient) -> None:
    product = create_product(owner)
    response = adjust(owner, product["id"], "add", 5)
    assert (response.status_code, response.json()["error"]["code"]) == (409, "STOCK_NOT_TRACKED")


def test_sales_move_stock(owner: TestClient, db_session: Session) -> None:
    bulb = create_product(owner, track_stock=True, opening_stock="10")
    wire = create_product(owner, name="Wire (untracked)")

    sale = owner.post(
        SALES,
        json={
            "items": [
                {"product_id": bulb["id"], "quantity": 2},
                {"product_id": bulb["id"], "quantity": 1},  # same product twice on one bill
                {"product_id": wire["id"], "quantity": 4},
            ]
        },
    ).json()["data"]
    assert stock(owner, bulb["id"]) == "7"
    assert stock(owner, wire["id"]) == "0"  # untracked: untouched

    # Editing re-applies: put back 3, take out 5.
    owner.put(f"{SALES}/{sale['id']}", json={"items": [{"product_id": bulb["id"], "quantity": 5}]})
    assert stock(owner, bulb["id"]) == "5"
    owner.post(f"{SALES}/{sale['id']}/cancel", json={"reason": "Returned"})
    assert stock(owner, bulb["id"]) == "10"

    assert [m for m, _, _ in ledger(owner, bulb["id"])] == [
        "OPENING",
        "SALE",
        "SALE_REVERSAL",
        "SALE",
        "SALE_REVERSAL",
    ]
    assert_ledger_matches(db_session, bulb["id"])


def test_selling_more_than_stock_goes_negative(owner: TestClient) -> None:
    bulb = create_product(owner, track_stock=True, opening_stock="2")
    sell(owner, bulb["id"], 5)
    product = owner.get(f"/api/v1/products/{bulb['id']}").json()["data"]
    assert (product["stock_quantity"], product["is_out_of_stock"]) == ("-3", True)


def test_cancel_restores_even_after_tracking_is_switched_off(
    owner: TestClient, db_session: Session
) -> None:
    bulb = create_product(owner, track_stock=True, opening_stock="10")
    sale = sell(owner, bulb["id"], 4)
    owner.patch(f"/api/v1/products/{bulb['id']}", json={"track_stock": False})
    owner.post(f"{SALES}/{sale['id']}/cancel", json={"reason": "Returned"})
    assert stock(owner, bulb["id"]) == "10"
    assert_ledger_matches(db_session, bulb["id"])


def test_low_stock_alerts_owners_once_per_drop(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    bulb = create_product(
        owner, name="LED Bulb", track_stock=True, opening_stock="10", reorder_level="5"
    )

    def low_stock_notes(client: TestClient) -> list[dict[str, Any]]:
        notes = client.get("/api/v1/notifications").json()["data"]
        return [n for n in notes if n["kind"] == "LOW_STOCK"]

    sell(staff, bulb["id"], 4)  # 10 -> 6: still fine
    assert low_stock_notes(owner) == []
    sell(staff, bulb["id"], 2)  # 6 -> 4: crosses the reorder level
    notes = low_stock_notes(owner)
    assert len(notes) == 1
    assert (notes[0]["title"], notes[0]["body"]) == (
        "Low stock: LED Bulb",
        "4 pcs left (reorder at 5)",
    )
    assert notes[0]["link"] == "/inventory?status=low"
    assert low_stock_notes(staff) == []  # owners only

    sell(staff, bulb["id"], 1)  # still low: no repeat
    assert len(low_stock_notes(owner)) == 1
    adjust(owner, bulb["id"], "add", 20)  # back up
    sell(staff, bulb["id"], 20)  # drops again -> alert again
    assert len(low_stock_notes(owner)) == 2


def test_inventory_list_and_summary(owner: TestClient) -> None:
    create_product(owner, name="Plenty", track_stock=True, opening_stock="50", reorder_level="5")
    create_product(
        owner, name="Running low", track_stock=True, opening_stock="3", reorder_level="5"
    )
    create_product(owner, name="Gone", track_stock=True, opening_stock="0", reorder_level="2")
    create_product(owner, name="Not tracked")

    def names(**params: Any) -> list[str]:
        return [p["name"] for p in owner.get(INVENTORY, params=params).json()["data"]]

    assert names() == ["Gone", "Plenty", "Running low"]
    assert names(status="low") == ["Gone", "Running low"]
    assert names(status="out") == ["Gone"]
    assert names(sort="-stock") == ["Plenty", "Running low", "Gone"]
    assert owner.get(f"{INVENTORY}/summary").json()["data"] == {
        "tracked": 3,
        "low_stock": 2,
        "out_of_stock": 1,
    }


def test_staff_can_receive_but_not_remove_or_count(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    bulb = create_product(owner, track_stock=True, opening_stock="10")

    assert staff.get(INVENTORY).status_code == 200
    assert staff.get(f"{INVENTORY}/{bulb['id']}/transactions").status_code == 200
    assert adjust(staff, bulb["id"], "add", 5).status_code == 200
    assert adjust(staff, bulb["id"], "remove", 1).status_code == 403
    assert adjust(staff, bulb["id"], "set", 0).status_code == 403
    assert stock(owner, bulb["id"]) == "15"
