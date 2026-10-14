"""Phase 14: suppliers, purchase bills, stock receipt, input GST, cost prices and gross profit."""

from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.utils.money import business_today
from tests.helpers import create_product, join_as_staff, owner_with_business

SUPPLIERS = "/api/v1/suppliers"
PURCHASES = "/api/v1/purchases"
PRODUCTS = "/api/v1/products"
REPORTS = "/api/v1/reports"
ORG = "/api/v1/organizations/current"
MH_GSTIN = "27ABCDE1234F1Z5"  # Maharashtra
MH_SUPPLIER_GSTIN = "27AAPFU0939F1ZV"
KA_SUPPLIER_GSTIN = "29PQRST6789K1Z2"  # Karnataka
TODAY = business_today()


def supplier(client: TestClient, **fields: Any) -> dict[str, Any]:
    response = client.post(SUPPLIERS, json={"name": "Gupta Wholesale", **fields})
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def bill_body(supplier_id: str, *lines: dict[str, Any], **fields: Any) -> dict[str, Any]:
    return {"supplier_id": supplier_id, "items": list(lines), **fields}


def purchase(client: TestClient, supplier_id: str, *lines: dict[str, Any], **fields: Any) -> Any:
    response = client.post(PURCHASES, json=bill_body(supplier_id, *lines, **fields))
    assert response.status_code == 201, response.text
    return response.json()["data"]


def product(client: TestClient, product_id: str) -> dict[str, Any]:
    response = client.get(f"{PRODUCTS}/{product_id}")
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def sell(client: TestClient, *lines: dict[str, Any]) -> dict[str, Any]:
    response = client.post("/api/v1/sales", json={"items": list(lines)})
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def summary_lines(client: TestClient) -> dict[str, Any]:
    response = client.get(
        f"{REPORTS}/summary",
        params={"date_from": (TODAY - timedelta(days=30)).isoformat(), "date_to": TODAY},
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    return {"lines": {r["item"]: r["amount"] for r in data["rows"]}, "notes": data["notes"]}


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    response = client.patch(ORG, json={"state": "Maharashtra", "gstin": MH_GSTIN})
    assert response.status_code == 200, response.text
    return client


@pytest.fixture
def gupta(owner: TestClient) -> dict[str, Any]:
    return supplier(owner, gstin=MH_SUPPLIER_GSTIN, phone="9876543210")


@pytest.fixture
def bulb(owner: TestClient) -> dict[str, Any]:
    return create_product(
        owner, name="LED Bulb", price="150", tax_rate="18", hsn_code="8539", track_stock=True
    )


# ---- suppliers ----------------------------------------------------------------------------


def test_supplier_crud_archive_and_gstin_rules(owner: TestClient) -> None:
    created = supplier(owner, gstin="27aapfu0939f1zv", phone="98765 43210", city="Pune")
    assert created["gstin"] == MH_SUPPLIER_GSTIN
    assert created["phone"] == "+919876543210"
    assert created["balance_due"] == "0.00"

    duplicate = owner.post(SUPPLIERS, json={"name": "Other", "gstin": MH_SUPPLIER_GSTIN})
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "SUPPLIER_GSTIN_EXISTS"
    bad = owner.post(SUPPLIERS, json={"name": "X", "gstin": "NOTAGSTIN"})
    assert bad.status_code == 422

    updated = owner.patch(f"{SUPPLIERS}/{created['id']}", json={"city": "", "notes": "Net 30"})
    assert updated.json()["data"]["city"] is None
    assert updated.json()["data"]["notes"] == "Net 30"

    assert owner.delete(f"{SUPPLIERS}/{created['id']}").json()["data"]["is_archived"] is True
    assert owner.get(SUPPLIERS).json()["pagination"]["total"] == 0
    # The GSTIN is free again while archived; restoring then clashes.
    other = supplier(owner, name="New Gupta", gstin=MH_SUPPLIER_GSTIN)
    clash = owner.post(f"{SUPPLIERS}/{created['id']}/restore")
    assert clash.status_code == 409
    owner.delete(f"{SUPPLIERS}/{other['id']}")
    assert owner.post(f"{SUPPLIERS}/{created['id']}/restore").status_code == 200

    found = owner.get(SUPPLIERS, params={"q": "43210"}).json()["data"]
    assert [s["id"] for s in found] == [created["id"]]
    actions = [
        a["action"] for a in owner.get(f"{SUPPLIERS}/{created['id']}/activity").json()["data"]
    ]
    assert "supplier.created" in actions and "supplier.restored" in actions


# ---- bills: totals, GST, stock --------------------------------------------------------------


def test_bill_brings_stock_in_splits_gst_and_sets_cost(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    data = purchase(
        owner,
        gupta["id"],
        {"product_id": bulb["id"], "quantity": 10, "unit_cost": "100", "discount": "50"},
        {"description": "Packing charges", "quantity": 1, "unit_cost": "40", "tax_rate": 18},
        bill_number="GW/2026/117",
        due_date=(TODAY + timedelta(days=30)).isoformat(),
    )
    assert data["display_number"] == "P-0001"
    assert data["supply_type"] == "INTRA"
    first, packing = data["items"]
    # 1000 - 50 = 950 taxable, 18% = 171.00, split 85.50 / 85.50; product's GST rate and HSN used.
    assert (first["taxable_amount"], first["tax_amount"]) == ("950.00", "171.00")
    assert (first["cgst_amount"], first["sgst_amount"], first["igst_amount"]) == (
        "85.50",
        "85.50",
        "0.00",
    )
    assert first["hsn_code"] == "8539" and first["description"] == "LED Bulb"
    assert packing["total"] == "47.20"
    assert (data["subtotal"], data["discount_total"], data["tax_total"], data["total"]) == (
        "1040.00",
        "50.00",
        "178.20",
        "1168.20",
    )
    assert data["payment_status"] == "UNPAID" and data["balance_due"] == "1168.20"

    stocked = product(owner, bulb["id"])
    assert stocked["stock_quantity"] == "10"
    assert stocked["cost_price"] == "95.00"  # 950 / 10, before GST (registered business)
    ledger = owner.get(f"/api/v1/inventory/{bulb['id']}/transactions").json()["data"]
    assert (ledger[0]["movement"], ledger[0]["purchase_id"], ledger[0]["reason"]) == (
        "PURCHASE",
        data["id"],
        "P-0001",
    )
    assert owner.get(f"{SUPPLIERS}/{gupta['id']}").json()["data"]["balance_due"] == "1168.20"


def test_supplier_in_another_state_is_igst(owner: TestClient, bulb: dict[str, Any]) -> None:
    ka = supplier(owner, name="Bengaluru Lights", gstin=KA_SUPPLIER_GSTIN)
    data = purchase(owner, ka["id"], {"product_id": bulb["id"], "quantity": 2, "unit_cost": "100"})
    assert data["supply_type"] == "INTER"
    assert data["supplier_state_code"] == "29"
    assert (data["igst_total"], data["cgst_total"]) == ("36.00", "0.00")


def test_weighted_average_cost_and_cancel_restores_it(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    purchase(owner, gupta["id"], {"product_id": bulb["id"], "quantity": 10, "unit_cost": "100"})
    second = purchase(
        owner, gupta["id"], {"product_id": bulb["id"], "quantity": 10, "unit_cost": "120"}
    )
    after = product(owner, bulb["id"])
    assert (after["stock_quantity"], after["cost_price"]) == ("20", "110.00")

    cancelled = owner.post(f"{PURCHASES}/{second['id']}/cancel", json={"reason": "Wrong supplier"})
    assert cancelled.status_code == 200
    assert cancelled.json()["data"]["status"] == "CANCELLED"
    restored = product(owner, bulb["id"])
    assert (restored["stock_quantity"], restored["cost_price"]) == ("10", "100.00")
    again = owner.post(f"{PURCHASES}/{second['id']}/cancel", json={"reason": "Twice"})
    assert again.status_code == 200  # idempotent
    assert product(owner, bulb["id"])["stock_quantity"] == "10"


def test_cost_kept_when_reversed_stock_was_already_sold(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    bill = purchase(
        owner, gupta["id"], {"product_id": bulb["id"], "quantity": 4, "unit_cost": "80"}
    )
    sell(owner, {"product_id": bulb["id"], "quantity": 4})
    owner.post(f"{PURCHASES}/{bill['id']}/cancel", json={"reason": "Returned later"})
    after = product(owner, bulb["id"])
    assert after["stock_quantity"] == "-4"  # the sold units are now unaccounted for
    assert after["cost_price"] == "80.00"  # nothing left to re-value: cost kept


def test_unregistered_business_includes_gst_in_cost(
    make_client: Callable[[], TestClient],
) -> None:
    owner = make_client()
    owner_with_business(owner, "small@example.com")  # no GSTIN: can't claim input credit
    item = create_product(owner, name="Rice 25kg", price="1500", tax_rate="5", track_stock=True)
    vendor = supplier(owner, name="Mandi Traders")
    purchase(owner, vendor["id"], {"product_id": item["id"], "quantity": 3, "unit_cost": "1000"})
    assert product(owner, item["id"])["cost_price"] == "1050.00"


def test_untracked_product_cost_is_latest_bill(owner: TestClient, gupta: dict[str, Any]) -> None:
    service = create_product(owner, name="AMC visit", price="500", kind="SERVICE")
    purchase(owner, gupta["id"], {"product_id": service["id"], "quantity": 1, "unit_cost": "300"})
    later = purchase(
        owner, gupta["id"], {"product_id": service["id"], "quantity": 2, "unit_cost": "350"}
    )
    assert product(owner, service["id"])["cost_price"] == "350.00"
    assert product(owner, service["id"])["stock_quantity"] == "0"
    owner.post(f"{PURCHASES}/{later['id']}/cancel", json={"reason": "Duplicate"})
    assert product(owner, service["id"])["cost_price"] == "300.00"


def test_edit_replaces_lines_and_moves_stock(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    bill = purchase(
        owner, gupta["id"], {"product_id": bulb["id"], "quantity": 10, "unit_cost": "100"}
    )
    response = owner.put(
        f"{PURCHASES}/{bill['id']}",
        json=bill_body(
            gupta["id"], {"product_id": bulb["id"], "quantity": 6, "unit_cost": "90"}, notes="Short"
        ),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert (data["display_number"], data["total"], data["notes"]) == ("P-0001", "637.20", "Short")
    after = product(owner, bulb["id"])
    assert (after["stock_quantity"], after["cost_price"]) == ("6", "90.00")


# ---- validation and duplicates ----------------------------------------------------------------


def test_duplicate_supplier_bill_number_is_blocked(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    line = {"product_id": bulb["id"], "quantity": 1, "unit_cost": "100"}
    first = purchase(owner, gupta["id"], line, bill_number="INV-55")
    clash = owner.post(PURCHASES, json=bill_body(gupta["id"], line, bill_number="inv-55"))
    assert clash.status_code == 409
    error = clash.json()["error"]
    assert error["code"] == "PURCHASE_BILL_EXISTS" and "P-0001" in error["message"]

    other = supplier(owner, name="Another Supplier")
    purchase(owner, other["id"], line, bill_number="INV-55")  # another supplier's numbering
    owner.post(f"{PURCHASES}/{first['id']}/cancel", json={"reason": "Entered twice"})
    purchase(owner, gupta["id"], line, bill_number="INV-55")  # cancelled bills don't count


def test_bill_validation(owner: TestClient, gupta: dict[str, Any]) -> None:
    def errors(body: dict[str, Any]) -> list[str]:
        response = owner.post(PURCHASES, json=body)
        assert response.status_code == 422, response.text
        return [d["field"] for d in response.json()["error"]["details"]]

    line = {"description": "Wire", "quantity": 1, "unit_cost": "10"}
    tomorrow = (TODAY + timedelta(days=1)).isoformat()
    assert "bill_date" in errors(bill_body(gupta["id"], line, bill_date=tomorrow))
    assert errors(bill_body(gupta["id"], {"quantity": 1, "unit_cost": "10"}))
    assert "items.0.discount" in errors(bill_body(gupta["id"], {**line, "discount": "11"}))
    assert errors(bill_body(gupta["id"], line, bill_date=TODAY.isoformat(), due_date="2000-01-01"))

    owner.delete(f"{SUPPLIERS}/{gupta['id']}")
    assert "supplier_id" in errors(bill_body(gupta["id"], line))


# ---- supplier payments ----------------------------------------------------------------------


def test_payments_lock_the_bill_until_voided(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    bill = purchase(
        owner, gupta["id"], {"product_id": bulb["id"], "quantity": 10, "unit_cost": "100"}
    )
    url = f"{PURCHASES}/{bill['id']}"

    over = owner.post(f"{url}/payments", json={"amount": "2000", "method": "UPI"})
    assert over.status_code == 422
    paid = owner.post(
        f"{url}/payments", json={"amount": "500", "method": "BANK_TRANSFER", "reference": "UTR1"}
    )
    assert paid.status_code == 201
    data = paid.json()["data"]
    assert (data["amount_paid"], data["balance_due"], data["payment_status"]) == (
        "500.00",
        "680.00",
        "PARTIAL",
    )

    edit = owner.put(
        url, json=bill_body(gupta["id"], {"description": "X", "quantity": 1, "unit_cost": "1"})
    )
    cancel = owner.post(f"{url}/cancel", json={"reason": "Mistake"})
    assert edit.status_code == cancel.status_code == 409
    assert cancel.json()["error"]["code"] == "PURCHASE_HAS_PAYMENTS"

    payment_id = data["payments"][0]["id"]
    voided = owner.post(f"/api/v1/supplier-payments/{payment_id}/void", json={"reason": "Bounced"})
    assert voided.json()["data"]["amount_paid"] == "0.00"
    assert owner.post(f"{url}/cancel", json={"reason": "Mistake"}).status_code == 200

    history = owner.get(f"{SUPPLIERS}/{gupta['id']}/payments").json()["data"]
    assert history[0]["is_voided"] is True and history[0]["purchase_display_number"] == "P-0001"


def test_paid_at_entry_and_supplier_totals(owner: TestClient, gupta: dict[str, Any]) -> None:
    line = {"description": "Cable roll", "quantity": 2, "unit_cost": "500", "tax_rate": 18}
    data = purchase(owner, gupta["id"], line, payment={"method": "CASH"})
    assert data["payment_status"] == "PAID" and data["payments"][0]["payment_date"] == str(TODAY)
    purchase(
        owner,
        gupta["id"],
        line,
        bill_date=(TODAY - timedelta(days=40)).isoformat(),
        due_date=(TODAY - timedelta(days=10)).isoformat(),
    )
    totals = owner.get(f"{SUPPLIERS}/{gupta['id']}/totals").json()["data"]
    assert totals == {
        "bills": 2,
        "purchased": "2360.00",
        "paid": "1180.00",
        "balance_due": "1180.00",
        "overdue": "1180.00",
    }
    owing = owner.get(SUPPLIERS, params={"owing": True, "sort": "-balance"}).json()["data"]
    assert [s["id"] for s in owing] == [gupta["id"]]
    listed = owner.get(PURCHASES, params={"payment": "overdue"}).json()["data"]
    assert [p["is_overdue"] for p in listed] == [True]


# ---- reports, profit and dashboard ----------------------------------------------------------


def test_gross_profit_only_counts_lines_with_known_cost(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    before = summary_lines(owner)
    assert not any(item.startswith("Gross profit") for item in before["lines"])
    assert any("Gross profit isn't shown" in note for note in before["notes"])

    purchase(owner, gupta["id"], {"product_id": bulb["id"], "quantity": 10, "unit_cost": "100"})
    sale = sell(
        owner,
        {"product_id": bulb["id"], "quantity": 2},  # 2 x 150 = 300, cost 200
        {"description": "Fitting charge", "quantity": 1, "unit_price": "200"},  # no cost
    )
    assert sale["total"] == "554.00"

    lines = summary_lines(owner)["lines"]
    assert lines["Sales with a known cost (60% of taxable sales)"] == "300.00"
    assert lines["Cost of those goods"] == "200.00"
    assert lines["Gross profit on those sales (33.3% margin)"] == "100.00"
    assert lines["Purchase bills (1 bill)"] == "1180.00"
    assert lines["GST paid on purchase bills (input)"] == "180.00"
    assert lines["Net GST (output − input)"] == "-126.00"  # 54 out - 180 in
    assert lines["You owe suppliers"] == "1180.00"

    params = {"date_from": TODAY.isoformat(), "date_to": TODAY.isoformat(), "group_by": "profit"}
    rows = owner.get(f"{REPORTS}/sales", params=params).json()["data"]["rows"]
    by_item = {r["item"]: r for r in rows}
    assert (by_item["LED Bulb"]["profit"], by_item["LED Bulb"]["margin"]) == ("100.00", "33.3")
    assert (by_item["Fitting charge"]["costed"], by_item["Fitting charge"]["margin"]) == (
        "0.00",
        None,
    )


def test_purchase_and_payables_reports(owner: TestClient, gupta: dict[str, Any]) -> None:
    ka = supplier(owner, name="Bengaluru Lights", gstin=KA_SUPPLIER_GSTIN)
    line = {"description": "Panel", "quantity": 1, "unit_cost": "1000", "tax_rate": 18}
    purchase(owner, gupta["id"], line, bill_number="A-1")
    purchase(owner, ka["id"], {**line, "tax_rate": 12}, due_date=TODAY.isoformat())
    params = {"date_from": TODAY.isoformat(), "date_to": TODAY.isoformat()}

    rates = owner.get(f"{REPORTS}/purchases", params={**params, "group_by": "gst_rate"})
    rows = rates.json()["data"]["rows"]
    assert [(r["rate"], r["cgst"], r["sgst"], r["igst"]) for r in rows] == [
        ("12", "0.00", "0.00", "120.00"),
        ("18", "90.00", "90.00", "0.00"),
    ]
    bills = owner.get(f"{REPORTS}/purchases", params={**params, "group_by": "gst_bills"})
    assert {r["bill"] for r in bills.json()["data"]["rows"]} == {"A-1", "Not entered"}

    payables = owner.get(f"{REPORTS}/payables").json()["data"]
    assert payables["totals"]["owed"] == "2300.00"
    assert {r["supplier"] for r in payables["rows"]} == {"Gupta Wholesale", "Bengaluru Lights"}

    csv = owner.get(
        f"{REPORTS}/purchases", params={**params, "group_by": "supplier", "format": "csv"}
    )
    assert csv.status_code == 200 and "Purchases by supplier" in csv.content.decode("utf-8")

    dashboard = owner.get("/api/v1/dashboard").json()["data"]
    assert dashboard["payables"]["owed"] == "2300.00"
    assert dashboard["payables"]["top_suppliers"][0]["name"] == "Gupta Wholesale"  # 1180 > 1120


def test_supplier_payments_count_in_cash_flow(owner: TestClient, gupta: dict[str, Any]) -> None:
    line = {"description": "Panel", "quantity": 1, "unit_cost": "1000"}
    purchase(owner, gupta["id"], line, payment={"method": "UPI", "amount": "400"})
    lines = summary_lines(owner)["lines"]
    assert lines["Paid to suppliers (1 payment)"] == "400.00"
    assert lines["Net cash flow"] == "-400.00"
    cash = owner.get("/api/v1/dashboard").json()["data"]["cash_flow"]
    assert (cash["cash_out"], cash["paid_to_suppliers"], cash["net"]) == (
        "400.00",
        "400.00",
        "-400.00",
    )


# ---- permissions ------------------------------------------------------------------------------


def test_staff_cannot_see_suppliers_purchases_or_costs(
    make_client: Callable[[], TestClient],
) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    item = create_product(owner, name="Bulb", price="150", track_stock=True, cost_price="99.5")
    assert item["cost_price"] == "99.50"
    vendor = supplier(owner)

    assert staff.get(f"{PRODUCTS}/{item['id']}").json()["data"]["cost_price"] is None
    listed = staff.get("/api/v1/inventory").json()["data"]
    assert [p["cost_price"] for p in listed] == [None]
    for path in (SUPPLIERS, PURCHASES, f"{SUPPLIERS}/{vendor['id']}", f"{PURCHASES}/summary"):
        assert staff.get(path).status_code == 403, path
    assert staff.post(SUPPLIERS, json={"name": "Sneaky"}).status_code == 403
    assert (
        staff.post(
            PURCHASES,
            json=bill_body(vendor["id"], {"description": "X", "quantity": 1, "unit_cost": "1"}),
        ).status_code
        == 403
    )
    params = {"date_from": TODAY.isoformat(), "date_to": TODAY.isoformat()}
    assert staff.get(f"{REPORTS}/purchases", params=params).status_code == 403
    assert staff.get(f"{REPORTS}/payables").status_code == 403


# ---- preview (Android app, Mobile M3) --------------------------------------------------------


def test_preview_matches_the_saved_bill_and_saves_nothing(
    owner: TestClient, gupta: dict[str, Any], bulb: dict[str, Any]
) -> None:
    stock_before = product(owner, bulb["id"])["stock_quantity"]
    body = bill_body(gupta["id"], {"product_id": bulb["id"], "quantity": "10", "unit_cost": "60"})
    response = owner.post(f"{PURCHASES}/preview", json=body)
    assert response.status_code == 200, response.text
    p = response.json()["data"]
    assert p["supply_type"] == "INTRA"
    assert p["items"][0]["description"] == bulb["name"]

    assert owner.get(PURCHASES).json()["pagination"]["total"] == 0
    assert product(owner, bulb["id"])["stock_quantity"] == stock_before  # no stock came in

    saved = purchase(
        owner, gupta["id"], {"product_id": bulb["id"], "quantity": "10", "unit_cost": "60"}
    )
    for key in ("subtotal", "tax_total", "total", "cgst_total", "sgst_total", "igst_total"):
        assert saved[key] == p[key], key
    assert saved["number"] == 1


def test_preview_uses_igst_for_an_out_of_state_supplier(
    owner: TestClient, bulb: dict[str, Any]
) -> None:
    karnataka = supplier(owner, name="Bengaluru Lights", gstin=KA_SUPPLIER_GSTIN)
    body = bill_body(
        karnataka["id"], {"product_id": bulb["id"], "quantity": "1", "unit_cost": "100"}
    )
    p = owner.post(f"{PURCHASES}/preview", json=body).json()["data"]
    assert p["supply_type"] == "INTER"
    assert p["cgst_total"] == "0.00"
    assert p["igst_total"] == p["tax_total"]


def test_preview_is_for_people_who_record_purchases(
    owner: TestClient, gupta: dict[str, Any], make_client: Callable[[], TestClient]
) -> None:
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    body = bill_body(gupta["id"], {"description": "Tape", "quantity": "1", "unit_cost": "10"})
    assert staff.post(f"{PURCHASES}/preview", json=body).status_code == 403
