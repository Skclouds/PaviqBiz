"""MANDATORY: user A can never see or change user B's business data.

Every future module (customers, sales, ...) adds its own cases to this file.
"""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from app.utils.money import business_today
from tests.helpers import add_member, me, owner_with_business, signup

CURRENT = "/api/v1/organizations/current"
MEMBERS = f"{CURRENT}/members"

Tenants = tuple[TestClient, TestClient, dict[str, str]]


@pytest.fixture
def two_tenants(make_client: Callable[[], TestClient]) -> Tenants:
    """Business A (owner A + one staff member) and business B (owner B)."""
    owner_a = make_client()
    org_a = owner_with_business(owner_a, "owner-a@example.com", "Business A")
    signup(make_client(), "staff-a@example.com")
    staff_a = add_member(owner_a, "staff-a@example.com")

    owner_b = make_client()
    owner_with_business(owner_b, "owner-b@example.com", "Business B")
    return owner_a, owner_b, {"org_a": org_a["id"], "staff_a_member": staff_a["id"]}


def test_cannot_switch_into_another_business(two_tenants: Tenants) -> None:
    _, owner_b, ids = two_tenants
    response = owner_b.post(
        "/api/v1/auth/switch-organization", json={"organization_id": ids["org_a"]}
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "ORGANIZATION_NOT_FOUND"
    assert me(owner_b)["organization"]["name"] == "Business B"


def test_only_sees_own_business_and_members(two_tenants: Tenants) -> None:
    _, owner_b, _ = two_tenants
    assert owner_b.get(CURRENT).json()["data"]["name"] == "Business B"
    emails = [m["email"] for m in owner_b.get(MEMBERS).json()["data"]]
    assert emails == ["owner-b@example.com"]
    assert [m["organization_name"] for m in me(owner_b)["memberships"]] == ["Business B"]


def test_cannot_modify_another_businesss_members_by_id(two_tenants: Tenants) -> None:
    owner_a, owner_b, ids = two_tenants
    target = f"{MEMBERS}/{ids['staff_a_member']}"

    promote = owner_b.patch(target, json={"role": "OWNER"})
    remove = owner_b.delete(target)

    assert promote.status_code == remove.status_code == 404
    assert promote.json()["error"]["code"] == "MEMBER_NOT_FOUND"
    roles = {m["email"]: m["role"] for m in owner_a.get(MEMBERS).json()["data"]}
    assert roles == {"owner-a@example.com": "OWNER", "staff-a@example.com": "STAFF"}


def test_client_supplied_organization_id_is_ignored(two_tenants: Tenants) -> None:
    owner_a, owner_b, ids = two_tenants

    # Extra fields naming another tenant are ignored; the session's business is what changes.
    owner_b.patch(CURRENT, json={"id": ids["org_a"], "organization_id": ids["org_a"], "city": "X"})
    owner_b.get(CURRENT, params={"organization_id": ids["org_a"]})

    assert owner_a.get(CURRENT).json()["data"]["city"] is None
    assert owner_b.get(CURRENT).json()["data"]["city"] == "X"


def test_activity_log_is_tenant_scoped(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    owner_a.patch(CURRENT, json={"city": "Pune"})

    b_entries = owner_b.get(f"{CURRENT}/activity").json()["data"]
    assert all(e["action"] != "member.added" for e in b_entries)  # A added staff, not B
    assert {e["action"] for e in b_entries} <= {"organization.created", "user.signed_up"}


# ---- Customers (Phase 3) -------------------------------------------------------------------

CUSTOMERS = "/api/v1/customers"


@pytest.fixture
def a_customer(two_tenants: Tenants) -> str:
    owner_a, _, _ = two_tenants
    response = owner_a.post(
        CUSTOMERS, json={"name": "Secret Customer", "phone": "9876543210", "city": "Pune"}
    )
    assert response.status_code == 201
    customer_id: str = response.json()["data"]["id"]
    return customer_id


def test_cannot_read_another_businesss_customer(two_tenants: Tenants, a_customer: str) -> None:
    _, owner_b, _ = two_tenants
    for path in (f"{CUSTOMERS}/{a_customer}", f"{CUSTOMERS}/{a_customer}/activity"):
        response = owner_b.get(path)
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "CUSTOMER_NOT_FOUND"


def test_cannot_change_another_businesss_customer(two_tenants: Tenants, a_customer: str) -> None:
    owner_a, owner_b, _ = two_tenants
    url = f"{CUSTOMERS}/{a_customer}"

    assert owner_b.patch(url, json={"name": "Hijacked"}).status_code == 404
    assert owner_b.delete(url).status_code == 404
    assert owner_b.post(f"{url}/restore").status_code == 404

    customer = owner_a.get(url).json()["data"]
    assert customer["name"] == "Secret Customer"
    assert customer["is_archived"] is False


def test_lists_search_and_facets_never_leak(two_tenants: Tenants, a_customer: str) -> None:
    _, owner_b, _ = two_tenants
    for params in ({}, {"q": "Secret"}, {"q": "98765"}, {"status": "all"}, {"city": "Pune"}):
        body = owner_b.get(CUSTOMERS, params=params).json()
        assert body["data"] == [] and body["pagination"]["total"] == 0
    facets = owner_b.get(f"{CUSTOMERS}/facets").json()["data"]
    assert facets == {"cities": [], "total_active": 0, "total_archived": 0}


def test_same_phone_allowed_in_different_businesses(two_tenants: Tenants, a_customer: str) -> None:
    _, owner_b, _ = two_tenants
    response = owner_b.post(CUSTOMERS, json={"name": "B's customer", "phone": "98765 43210"})
    assert response.status_code == 201  # uniqueness is per business, and reveals nothing about A


# ---- Products & sales (Phase 4) ------------------------------------------------------------

PRODUCTS = "/api/v1/products"
SALES = "/api/v1/sales"


@pytest.fixture
def a_sale(two_tenants: Tenants, a_customer: str) -> dict[str, str]:
    owner_a, _, _ = two_tenants
    product = owner_a.post(PRODUCTS, json={"name": "Secret Product", "price": 100, "sku": "SEC-1"})
    assert product.status_code == 201
    product_id: str = product.json()["data"]["id"]
    sale = owner_a.post(
        SALES,
        json={"customer_id": a_customer, "items": [{"product_id": product_id, "quantity": 2}]},
    )
    assert sale.status_code == 201
    return {"product": product_id, "sale": sale.json()["data"]["id"], "customer": a_customer}


def test_cannot_see_or_change_another_businesss_products(
    two_tenants: Tenants, a_sale: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    url = f"{PRODUCTS}/{a_sale['product']}"
    assert owner_b.get(url).status_code == 404
    assert owner_b.patch(url, json={"price": 1}).status_code == 404
    assert owner_b.delete(url).status_code == 404
    assert owner_b.get(PRODUCTS, params={"q": "Secret", "status": "all"}).json()["data"] == []
    assert owner_a.get(url).json()["data"]["price"] == "100.00"
    # SKU uniqueness is per business.
    assert (
        owner_b.post(PRODUCTS, json={"name": "Mine", "price": 1, "sku": "sec-1"}).status_code == 201
    )


def test_cannot_see_or_change_another_businesss_sales(
    two_tenants: Tenants, a_sale: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    url = f"{SALES}/{a_sale['sale']}"
    for response in (
        owner_b.get(url),
        owner_b.get(f"{url}/activity"),
        owner_b.put(url, json={"items": [{"description": "X", "quantity": 1, "unit_price": 1}]}),
        owner_b.post(f"{url}/cancel", json={"reason": "Hijack attempt"}),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "SALE_NOT_FOUND"

    assert owner_b.get(SALES, params={"status": "all"}).json()["data"] == []
    assert owner_b.get(SALES, params={"customer_id": a_sale["customer"]}).json()["data"] == []
    summary = owner_b.get(f"{SALES}/summary").json()["data"]
    assert (summary["count"], summary["total_sales"]) == (0, "0.00")
    assert owner_a.get(url).json()["data"]["status"] == "COMPLETED"


def test_cannot_sell_using_another_businesss_customer_or_product(
    two_tenants: Tenants, a_sale: dict[str, str]
) -> None:
    _, owner_b, _ = two_tenants
    with_customer = owner_b.post(
        SALES,
        json={
            "customer_id": a_sale["customer"],
            "items": [{"description": "X", "quantity": 1, "unit_price": 1}],
        },
    )
    with_product = owner_b.post(
        SALES, json={"items": [{"product_id": a_sale["product"], "quantity": 1}]}
    )
    # Same response as for an id that doesn't exist: nothing about A is revealed.
    assert with_customer.json()["error"]["details"] == [
        {"field": "customer_id", "message": "Customer not found"}
    ]
    assert with_product.json()["error"]["details"] == [
        {"field": "items.0.product_id", "message": "Product not found"}
    ]


# ---- Payments (Phase 5) ----------------------------------------------------------------------

PAYMENTS = "/api/v1/payments"


def test_cannot_pay_void_or_see_another_businesss_payments(
    two_tenants: Tenants, a_sale: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    paid = owner_a.post(f"{SALES}/{a_sale['sale']}/payments", json={"amount": 50, "method": "CASH"})
    assert paid.status_code == 201
    payment_id = paid.json()["data"]["payments"][0]["id"]

    pay = owner_b.post(f"{SALES}/{a_sale['sale']}/payments", json={"amount": 50, "method": "CASH"})
    assert (pay.status_code, pay.json()["error"]["code"]) == (404, "SALE_NOT_FOUND")
    void = owner_b.post(f"{PAYMENTS}/{payment_id}/void", json={"reason": "Hijack attempt"})
    assert (void.status_code, void.json()["error"]["code"]) == (404, "PAYMENT_NOT_FOUND")

    assert owner_b.get(PAYMENTS, params={"include_voided": True}).json()["data"] == []
    assert owner_b.get(PAYMENTS, params={"customer_id": a_sale["customer"]}).json()["data"] == []
    assert owner_b.get(f"{PAYMENTS}/summary").json()["data"]["total"] == "0.00"

    sale = owner_a.get(f"{SALES}/{a_sale['sale']}").json()["data"]
    assert (sale["amount_paid"], sale["payments"][0]["is_voided"]) == ("50.00", False)


# ---- Expenses (Phase 6) ----------------------------------------------------------------------

EXPENSES = "/api/v1/expenses"
CATEGORIES = "/api/v1/expense-categories"


def test_cannot_see_or_change_another_businesss_expenses(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    a_rent = next(c for c in owner_a.get(CATEGORIES).json()["data"] if c["name"] == "Rent")
    a_expense = owner_a.post(
        EXPENSES, json={"category_id": a_rent["id"], "amount": "9999", "payee": "Secret landlord"}
    ).json()["data"]

    for response in (
        owner_b.get(f"{EXPENSES}/{a_expense['id']}"),
        owner_b.patch(f"{EXPENSES}/{a_expense['id']}", json={"amount": 1}),
        owner_b.delete(f"{EXPENSES}/{a_expense['id']}"),
    ):
        assert response.status_code == 404
    assert owner_b.get(EXPENSES, params={"q": "Secret"}).json()["data"] == []
    assert owner_b.get(f"{EXPENSES}/summary").json()["data"]["total"] == "0.00"

    # B's categories are its own; A's category can't be used or renamed by B.
    assert a_rent["id"] not in [c["id"] for c in owner_b.get(CATEGORIES).json()["data"]]
    misuse = owner_b.post(EXPENSES, json={"category_id": a_rent["id"], "amount": 1})
    assert misuse.json()["error"]["details"] == [
        {"field": "category_id", "message": "Category not found"}
    ]
    assert (
        owner_b.patch(f"{CATEGORIES}/{a_rent['id']}", json={"name": "Hijacked"}).status_code == 404
    )
    assert owner_b.delete(f"{CATEGORIES}/{a_rent['id']}").status_code == 404

    assert owner_a.get(f"{EXPENSES}/{a_expense['id']}").json()["data"]["amount"] == "9999.00"


# ---- Tasks & notifications (Phase 7) -------------------------------------------------------

TASKS = "/api/v1/tasks"


def test_cannot_see_or_change_another_businesss_tasks(
    two_tenants: Tenants, a_customer: str
) -> None:
    owner_a, owner_b, _ = two_tenants
    a_task = owner_a.post(TASKS, json={"title": "Secret plan", "customer_id": a_customer}).json()[
        "data"
    ]
    b_user = me(owner_b)["user"]["id"]

    for response in (
        owner_b.get(f"{TASKS}/{a_task['id']}"),
        owner_b.patch(f"{TASKS}/{a_task['id']}", json={"status": "DONE"}),
        owner_b.delete(f"{TASKS}/{a_task['id']}"),
    ):
        assert response.status_code == 404
    assert owner_b.get(TASKS, params={"status": "all"}).json()["data"] == []
    assert owner_b.get(f"{TASKS}/summary").json()["data"]["open"] == 0

    # B can't link A's customer, and A can't assign work to B (not a member).
    linked = owner_b.post(TASKS, json={"title": "X", "customer_id": a_customer})
    assert linked.json()["error"]["details"] == [
        {"field": "customer_id", "message": "Customer not found"}
    ]
    assigned = owner_a.post(TASKS, json={"title": "X", "assignee_id": b_user})
    assert assigned.json()["error"]["details"] == [
        {"field": "assignee_id", "message": "Not a member of this business"}
    ]
    assert owner_b.get("/api/v1/notifications").json()["data"] == []
    assert owner_a.get(f"{TASKS}/{a_task['id']}").json()["data"]["status"] == "TODO"


# ---- Inventory (Phase 8) ---------------------------------------------------------------------

INVENTORY = "/api/v1/inventory"


def test_cannot_see_or_change_another_businesss_stock(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    a_product = owner_a.post(
        "/api/v1/products",
        json={"name": "Secret stock", "price": 10, "track_stock": True, "opening_stock": "7"},
    ).json()["data"]

    for response in (
        owner_b.post(f"{INVENTORY}/{a_product['id']}/adjust", json={"mode": "set", "quantity": 0}),
        owner_b.get(f"{INVENTORY}/{a_product['id']}/transactions"),
    ):
        assert response.status_code == 404
    assert owner_b.get(INVENTORY).json()["data"] == []
    assert owner_b.get(f"{INVENTORY}/summary").json()["data"]["tracked"] == 0
    assert (
        owner_a.get(f"/api/v1/products/{a_product['id']}").json()["data"]["stock_quantity"] == "7"
    )


# ---- Dashboard (Phase 9) ---------------------------------------------------------------------


def test_dashboard_only_counts_your_own_business(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    owner_a.post(
        "/api/v1/sales",
        json={"items": [{"description": "Secret job", "unit_price": "5000", "quantity": 1}]},
    )
    data = owner_b.get("/api/v1/dashboard").json()["data"]
    assert (data["sales"]["total"], data["dues"]["outstanding"]) == ("0.00", "0.00")
    assert data["top_products"] == []
    assert data["dues"]["top_customers"] == []
    assert {p["sales"] for p in data["trend"]} == {"0.00"}


# ---- Reports (Phase 10) ----------------------------------------------------------------------


def test_reports_only_cover_your_own_business(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    owner_a.post(
        "/api/v1/sales",
        json={
            "items": [{"description": "Secret job", "unit_price": "5000", "quantity": 1}],
            "due_date": "2099-01-01",
        },
    )
    today = owner_b.get("/api/v1/dashboard").json()["data"]["period"]["date_to"]
    params = {"date_from": today, "date_to": today, "group_by": "customer"}
    assert owner_b.get("/api/v1/reports/sales", params=params).json()["data"]["rows"] == []
    assert owner_b.get("/api/v1/reports/dues").json()["data"]["rows"] == []


# ---- Invoices & receipts (Phase 12) --------------------------------------------------------


def test_cannot_download_another_businesss_invoice_or_receipt(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    a_sale = owner_a.post(
        "/api/v1/sales",
        json={
            "items": [{"description": "Secret job", "unit_price": "5000", "quantity": 1}],
            "payment": {"method": "CASH"},
        },
    ).json()["data"]
    payment_id = a_sale["payments"][0]["id"]
    assert owner_b.get(f"/api/v1/sales/{a_sale['id']}/invoice.pdf").status_code == 404
    assert owner_b.get(f"/api/v1/payments/{payment_id}/receipt.pdf").status_code == 404
    assert owner_a.get(f"/api/v1/sales/{a_sale['id']}/invoice.pdf").status_code == 200


# ---- Invitations (Phase 13) ----------------------------------------------------------------


def test_cannot_see_or_manage_another_businesss_invitations(two_tenants: Tenants) -> None:
    from tests.helpers import verify_email

    owner_a, owner_b, _ = two_tenants
    verify_email(owner_a, owner_a.get("/api/v1/auth/me").json()["data"]["user"]["email"])
    invitation = owner_a.post(
        "/api/v1/organizations/current/invitations", json={"email": "new@example.com"}
    ).json()["data"]
    assert owner_b.get("/api/v1/organizations/current/invitations").json()["data"] == []
    for response in (
        owner_b.post(f"/api/v1/organizations/current/invitations/{invitation['id']}/resend"),
        owner_b.delete(f"/api/v1/organizations/current/invitations/{invitation['id']}"),
    ):
        assert response.status_code == 404


# ---- Suppliers & purchases (Phase 14) ----------------------------------------------------------

SUPPLIERS = "/api/v1/suppliers"
PURCHASES = "/api/v1/purchases"


@pytest.fixture
def a_purchase(two_tenants: Tenants, a_sale: dict[str, str]) -> dict[str, str]:
    owner_a, _, _ = two_tenants
    supplier = owner_a.post(SUPPLIERS, json={"name": "Secret Supplier", "gstin": "27AAPFU0939F1ZV"})
    assert supplier.status_code == 201
    supplier_id = supplier.json()["data"]["id"]
    bill = owner_a.post(
        PURCHASES,
        json={
            "supplier_id": supplier_id,
            "bill_number": "SS-1",
            "items": [{"product_id": a_sale["product"], "quantity": 5, "unit_cost": "60"}],
            "payment": {"method": "CASH", "amount": "10"},
        },
    )
    assert bill.status_code == 201, bill.text
    data = bill.json()["data"]
    return {
        "supplier": supplier_id,
        "purchase": data["id"],
        "payment": data["payments"][0]["id"],
        "product": a_sale["product"],
    }


def test_cannot_see_or_change_another_businesss_suppliers(
    two_tenants: Tenants, a_purchase: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    url = f"{SUPPLIERS}/{a_purchase['supplier']}"
    for response in (
        owner_b.get(url),
        owner_b.patch(url, json={"name": "Hijacked"}),
        owner_b.delete(url),
        owner_b.post(f"{url}/restore"),
        owner_b.get(f"{url}/totals"),
        owner_b.get(f"{url}/payments"),
        owner_b.get(f"{url}/activity"),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "SUPPLIER_NOT_FOUND"
    assert owner_b.get(SUPPLIERS, params={"q": "Secret", "status": "all"}).json()["data"] == []
    # GSTIN uniqueness is per business.
    other = owner_b.post(SUPPLIERS, json={"name": "Mine", "gstin": "27AAPFU0939F1ZV"})
    assert other.status_code == 201
    assert owner_a.get(url).json()["data"]["name"] == "Secret Supplier"


def test_cannot_see_change_or_pay_another_businesss_purchases(
    two_tenants: Tenants, a_purchase: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    url = f"{PURCHASES}/{a_purchase['purchase']}"
    line = {"description": "X", "quantity": 1, "unit_cost": 1}
    mine = owner_b.post(SUPPLIERS, json={"name": "B Supplier"}).json()["data"]["id"]
    for response in (
        owner_b.get(url),
        owner_b.get(f"{url}/activity"),
        owner_b.put(url, json={"supplier_id": mine, "items": [line]}),
        owner_b.post(f"{url}/cancel", json={"reason": "Hijack attempt"}),
        owner_b.post(f"{url}/payments", json={"amount": 1, "method": "CASH"}),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "PURCHASE_NOT_FOUND"
    void = owner_b.post(
        f"/api/v1/supplier-payments/{a_purchase['payment']}/void", json={"reason": "Hijack"}
    )
    assert (void.status_code, void.json()["error"]["code"]) == (404, "PAYMENT_NOT_FOUND")

    assert owner_b.get(PURCHASES, params={"status": "all"}).json()["data"] == []
    assert owner_b.get(f"{PURCHASES}/summary").json()["data"]["total"] == "0.00"
    assert owner_b.get("/api/v1/dashboard").json()["data"]["payables"]["owed"] == "0.00"
    report = owner_b.get("/api/v1/reports/payables").json()["data"]
    assert report["rows"] == []

    bill = owner_a.get(url).json()["data"]
    assert (bill["status"], bill["amount_paid"]) == ("COMPLETED", "10.00")


def test_cannot_buy_from_another_businesss_supplier_or_into_their_product(
    two_tenants: Tenants, a_purchase: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    mine = owner_b.post(SUPPLIERS, json={"name": "B Supplier"}).json()["data"]["id"]
    with_supplier = owner_b.post(
        PURCHASES,
        json={
            "supplier_id": a_purchase["supplier"],
            "items": [{"description": "X", "quantity": 1, "unit_cost": 1}],
        },
    )
    with_product = owner_b.post(
        PURCHASES,
        json={
            "supplier_id": mine,
            "items": [{"product_id": a_purchase["product"], "quantity": 99, "unit_cost": 1}],
        },
    )
    assert with_supplier.json()["error"]["details"] == [
        {"field": "supplier_id", "message": "Supplier not found"}
    ]
    assert with_product.json()["error"]["details"] == [
        {"field": "items.0.product_id", "message": "Product not found"}
    ]
    product = owner_a.get(f"{PRODUCTS}/{a_purchase['product']}").json()["data"]
    assert product["cost_price"] == "60.00"  # B's attempts changed nothing


# ---- Collections (Phase 15) ------------------------------------------------------------------


def test_cannot_see_or_chase_another_businesss_customers(
    two_tenants: Tenants, a_sale: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    customer = a_sale["customer"]
    promise = owner_a.post(
        f"/api/v1/customers/{customer}/promises",
        json={"amount": "50", "promised_date": business_today().isoformat()},
    ).json()["data"]

    base = f"/api/v1/customers/{customer}"
    for response in (
        owner_b.get(f"{base}/statement"),
        owner_b.get(f"{base}/statement.pdf"),
        owner_b.get(f"{base}/collections"),
        owner_b.get(f"{base}/reminder"),
        owner_b.post(f"{base}/promises", json={"amount": "1", "promised_date": "2026-12-01"}),
        owner_b.post(f"{base}/followups", json={"kind": "CALL"}),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "CUSTOMER_NOT_FOUND"
    cancel = owner_b.post(f"/api/v1/collections/promises/{promise['id']}/cancel", json={})
    assert (cancel.status_code, cancel.json()["error"]["code"]) == (404, "PROMISE_NOT_FOUND")

    assert owner_b.get("/api/v1/collections").json()["data"] == []
    assert owner_b.get("/api/v1/collections/summary").json()["data"]["customers_owing"] == 0
    card = owner_a.get(f"{base}/collections").json()["data"]
    assert card["promise"]["id"] == promise["id"]
    assert card["followups"] == []


# ---- Messaging (Phase 17) ----------------------------------------------------------------------


def test_cannot_message_or_see_another_businesss_customers(
    two_tenants: Tenants, a_sale: dict[str, str]
) -> None:
    owner_a, owner_b, _ = two_tenants
    customer = a_sale["customer"]
    sent = owner_a.post(
        "/api/v1/messages",
        json={
            "customer_id": customer,
            "kind": "INVOICE",
            "sale_id": a_sale["sale"],
            "channel": "EMAIL",
        },
    )
    # A's customer has no email: A can't send either, but gets a reason, not a 404.
    assert sent.status_code == 409

    target = {"customer_id": customer, "kind": "INVOICE", "sale_id": a_sale["sale"]}
    for response in (
        owner_b.post("/api/v1/messages/preview", json=target),
        owner_b.post("/api/v1/messages", json={**target, "channel": "EMAIL"}),
        owner_b.get(f"/api/v1/customers/{customer}/messaging"),
        owner_b.patch(
            f"/api/v1/customers/{customer}/messaging",
            json={"whatsapp_consent": True, "whatsapp_consent_note": "Hijack"},
        ),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "CUSTOMER_NOT_FOUND"

    # B's own customer with A's sale id: still not found.
    mine = owner_b.post("/api/v1/customers", json={"name": "B Customer", "email": "b@example.com"})
    preview = owner_b.post(
        "/api/v1/messages/preview",
        json={
            "customer_id": mine.json()["data"]["id"],
            "kind": "INVOICE",
            "sale_id": a_sale["sale"],
        },
    )
    assert preview.status_code == 422

    settings_a = owner_a.get("/api/v1/messaging/settings").json()["data"]
    settings_b = owner_b.get("/api/v1/messaging/settings").json()["data"]
    assert settings_a["webhook_url"] != settings_b["webhook_url"]
    assert settings_a["verify_token"] != settings_b["verify_token"]
    assert owner_b.get("/api/v1/messages").json()["data"] == []
    assert owner_b.get("/api/v1/customers/" + customer + "/messaging").status_code == 404


# ---- PaviqBiz billing (Phase 19) ------------------------------------------------------------


def test_cannot_touch_another_businesss_billing_records(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    order = owner_a.post(
        "/api/v1/billing/checkout", json={"plan_code": "GROWTH", "cycle": "MONTHLY"}
    ).json()["data"]
    payment = f"/api/v1/billing/payments/{order['payment_id']}"

    verify = owner_b.post(
        f"{payment}/verify", json={"provider_payment_id": "pay_x", "signature": "fake-success"}
    )
    failed = owner_b.post(f"{payment}/failed", json={"reason": "not mine"})
    pdf = owner_b.get(f"{payment}/invoice.pdf")
    assert verify.status_code == failed.status_code == pdf.status_code == 404
    assert verify.json()["error"]["code"] == "BILLING_PAYMENT_NOT_FOUND"
    # Business A's plan is untouched, and B's billing shows only B.
    assert owner_a.get("/api/v1/billing").json()["data"]["subscription"]["status"] == "TRIALING"
    assert owner_b.get("/api/v1/billing/payments").json()["data"] == []


# ---- AI assistant (Phase 20) ----------------------------------------------------------------


def test_cannot_read_or_act_on_another_businesss_assistant_data(
    two_tenants: Tenants, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.assistant.provider import ModelReply
    from app.services import assistant_service

    replies = [
        ModelReply([{"type": "tool_use", "id": "t1", "name": "propose_task",
                     "input": {"title": "Owner A's task"}}], "tool_use"),
        ModelReply([{"type": "text", "text": "Ready to confirm."}], "end_turn"),
    ]  # fmt: skip

    class Model:
        def reply(self, **_: object) -> ModelReply:
            return replies.pop(0)

    monkeypatch.setattr(assistant_service, "_model", lambda: Model())
    owner_a, owner_b, _ = two_tenants
    data = owner_a.post("/api/v1/assistant/ask", json={"question": "Make a task"}).json()["data"]
    conversation, action = data["conversation"]["id"], data["answer"]["actions"][0]["id"]

    assert owner_b.get(f"/api/v1/assistant/conversations/{conversation}").status_code == 404
    assert owner_b.delete(f"/api/v1/assistant/conversations/{conversation}").status_code == 404
    assert owner_b.post(f"/api/v1/assistant/actions/{action}/confirm").status_code == 404
    assert owner_b.post(f"/api/v1/assistant/actions/{action}/cancel").status_code == 404
    assert owner_b.get("/api/v1/assistant/conversations").json()["data"] == []
    assert owner_a.post(f"/api/v1/assistant/actions/{action}/confirm").status_code == 200


def test_cannot_see_or_commit_another_businesss_imports(two_tenants: Tenants) -> None:
    import base64

    owner_a, owner_b, _ = two_tenants
    content = base64.b64encode(b"Name,Phone\nRavi Kumar,9876543210\n").decode()
    batch = owner_a.post(
        "/api/v1/imports/customers/preview", json={"filename": "a.csv", "content_base64": content}
    ).json()["data"]

    assert owner_b.get(f"/api/v1/imports/{batch['id']}").status_code == 404
    assert owner_b.post(f"/api/v1/imports/{batch['id']}/commit").status_code == 404
    assert owner_b.get("/api/v1/imports").json()["data"] == []
    # B's own import isn't blocked by A's customer with the same phone.
    mine = owner_b.post(
        "/api/v1/imports/customers/preview", json={"filename": "b.csv", "content_base64": content}
    ).json()["data"]
    assert [r["status"] for r in mine["rows"]] == ["ready"]


def test_sale_preview_cannot_price_another_businesss_products(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    product = owner_a.post("/api/v1/products", json={"name": "A's item", "price": "50"}).json()
    response = owner_b.post(
        "/api/v1/sales/preview",
        json={"items": [{"product_id": product["data"]["id"], "quantity": "1"}]},
    )
    assert response.status_code == 422
    assert "A's item" not in response.text


def test_purchase_preview_cannot_use_another_businesss_supplier(two_tenants: Tenants) -> None:
    owner_a, owner_b, _ = two_tenants
    supplier = owner_a.post("/api/v1/suppliers", json={"name": "A's Supplier"}).json()["data"]
    response = owner_b.post(
        "/api/v1/purchases/preview",
        json={
            "supplier_id": supplier["id"],
            "items": [{"description": "x", "quantity": "1", "unit_cost": "1"}],
        },
    )
    assert response.status_code == 422
    assert "A's Supplier" not in response.text
