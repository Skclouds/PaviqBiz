"""Phase 21: customer and product import from Excel/CSV."""

import base64
import io
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.imports.spreadsheet import MAX_ROWS, SpreadsheetError, normalise_header, read_spreadsheet
from app.maintenance.cleanup import run_cleanup
from app.models.base import utc_now
from app.models.data_import import ImportBatch
from tests.helpers import create_customer, create_product, join_as_staff, owner_with_business

IMPORTS = "/api/v1/imports"


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    return client


def upload(client: TestClient, kind: str, content: str | bytes, filename: str = "list.csv") -> Any:
    raw = content.encode("utf-8") if isinstance(content, str) else content
    return client.post(
        f"{IMPORTS}/{kind}/preview",
        json={"filename": filename, "content_base64": base64.b64encode(raw).decode()},
    )


def preview(client: TestClient, kind: str, content: str | bytes, **kw: Any) -> dict[str, Any]:
    response = upload(client, kind, content, **kw)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def commit(client: TestClient, batch_id: str) -> dict[str, Any]:
    response = client.post(f"{IMPORTS}/{batch_id}/commit")
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def statuses(data: dict[str, Any]) -> list[str]:
    return [r["status"] for r in data["rows"]]


def xlsx(rows: list[list[object]]) -> bytes:
    from openpyxl import Workbook

    book = Workbook()
    sheet = book.active
    assert sheet is not None
    for row in rows:
        sheet.append(row)
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


# ---- reading files --------------------------------------------------------------------------


def test_headers_match_hindi_marathi_and_punctuation() -> None:
    assert normalise_header("GST No.") == "gstno"
    assert normalise_header(" Sale Price (₹) ") == "saleprice"
    assert normalise_header("मोबाइल") == "मोबाइल"  # Devanagari isn't stripped


def test_csv_with_bom_semicolons_and_excel_numbers() -> None:
    sheet = read_spreadsheet("a.csv", "﻿Name;Phone\nRavi;9876543210\n\n".encode())
    assert sheet.headers == ["Name", "Phone"]
    assert sheet.rows == [(2, ["Ravi", "9876543210"])]


def test_xlsx_numbers_come_back_without_float_noise() -> None:
    sheet = read_spreadsheet(
        "a.xlsx", xlsx([["Name", "Phone", "Price"], ["Ravi", 9876543210, 12.5]])
    )
    assert sheet.rows == [(2, ["Ravi", "9876543210", "12.5"])]


@pytest.mark.parametrize(
    ("filename", "data", "message"),
    [
        ("a.csv", b"", "empty"),
        ("a.xls", b"\xd0\xcf", ".xls"),
        ("a.pdf", b"%PDF", "Upload an Excel"),
        ("a.xlsx", b"not a zip", "doesn't look like"),
        ("a.xlsx", b"PK broken zip", "couldn't open"),
        ("a.csv", b"Name\n", "no data rows"),
        ("a.csv", ("Name\n" + "x\n" * (MAX_ROWS + 1)).encode(), "at most"),
    ],
)
def test_unreadable_or_oversized_files_are_refused(
    filename: str, data: bytes, message: str
) -> None:
    with pytest.raises(SpreadsheetError, match=message):
        read_spreadsheet(filename, data)


def test_file_over_2mb_is_refused_before_reading(owner: TestClient) -> None:
    response = upload(owner, "customers", b"a" * (2 * 1024 * 1024 + 10))
    assert response.status_code == 422


def test_bad_base64_and_missing_required_column(owner: TestClient) -> None:
    bad = owner.post(
        f"{IMPORTS}/customers/preview", json={"filename": "a.csv", "content_base64": "%%%"}
    )
    assert bad.status_code == 422
    missing = upload(owner, "products", "Name,Unit\nBulb,pcs\n")
    assert missing.status_code == 422
    assert "Price" in missing.json()["error"]["details"][0]["message"]


# ---- customers ------------------------------------------------------------------------------


def test_customer_preview_checks_rows_and_saves_nothing(owner: TestClient) -> None:
    create_customer(owner, name="Existing Shop", phone="9876500000")
    data = preview(
        owner,
        "customers",
        "Customer name,Mobile No.,Email ID,City,Ignored column\n"
        "Ravi Kumar,98765 43210,ravi@example.com,Pune,x\n"
        "Asha,12345,,Nashik,\n"  # bad phone
        "Old customer,+91 98765 00000,,,\n"  # already in PaviqBiz
        "Ravi again,9876543210,,,\n"  # same phone as row 2
        "Nisha,,not-an-email,,\n",
    )
    assert statuses(data) == ["ready", "error", "duplicate", "duplicate", "error"]
    assert (data["ready_rows"], data["duplicate_rows"], data["error_rows"]) == (1, 2, 2)
    assert data["rows"][1]["errors"][0]["field"] == "phone"
    assert "Existing Shop" in data["rows"][2]["note"]
    assert data["rows"][3]["note"] == "Same phone number as row 2"
    assert {"header": "Ignored column", "field": None} in data["columns"]
    assert owner.get("/api/v1/customers").json()["pagination"]["total"] == 1  # nothing added


def test_commit_creates_ready_rows_once_with_audit(owner: TestClient) -> None:
    data = preview(
        owner, "customers", "नाम,मोबाइल,शहर\nरवि कुमार,9876543210,पुणे\nAsha Traders,,Nashik\nX,,\n"
    )
    assert statuses(data) == ["ready", "ready", "error"]
    assert data["rows"][2]["errors"][0]["message"] == "Too short: write at least 2 letters"
    result = commit(owner, data["id"])
    assert (result["created_count"], result["skipped_errors"]) == (2, 1)
    assert commit(owner, data["id"])["created_count"] == 2  # repeating doesn't add them again
    customers = owner.get("/api/v1/customers").json()["data"]
    assert sorted(c["name"] for c in customers) == ["Asha Traders", "रवि कुमार"]
    ravi = next(c for c in customers if c["phone"])
    assert (ravi["phone"], ravi["city"]) == ("+919876543210", "पुणे")

    activity = owner.get(f"/api/v1/customers/{ravi['id']}/activity").json()["data"]
    assert activity[0]["details"]["source"] == "import"
    history = owner.get(IMPORTS).json()["data"]
    assert (history[0]["status"], history[0]["created_count"]) == ("COMMITTED", 2)


def test_name_only_rows_are_duplicates_by_name(owner: TestClient) -> None:
    create_customer(owner, name="Asha Traders")
    data = preview(owner, "customers", "Name,Phone\nasha traders,\nAsha Traders,9876543210\n")
    # Without a phone, the same name is treated as the same customer; with one, it's allowed.
    assert statuses(data) == ["duplicate", "ready"]


def test_commit_rechecks_records_added_after_the_preview(owner: TestClient) -> None:
    data = preview(owner, "customers", "Name,Phone\nRavi,9876543210\nAsha,9876543211\n")
    create_customer(owner, name="Ravi K", phone="9876543210")  # added meanwhile
    result = commit(owner, data["id"])
    assert (result["created_count"], result["skipped_duplicates"]) == (1, 1)
    assert owner.get("/api/v1/customers").json()["pagination"]["total"] == 2


def test_expired_preview_cannot_be_committed(owner: TestClient, db_session: Session) -> None:
    data = preview(owner, "customers", "Name\nRavi Kumar\n")
    db_session.execute(update(ImportBatch).values(created_at=utc_now() - timedelta(hours=2)))
    db_session.commit()
    response = owner.post(f"{IMPORTS}/{data['id']}/commit")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "IMPORT_EXPIRED"


def test_same_file_again_is_flagged(owner: TestClient) -> None:
    content = "Name,Phone\nRavi,9876543210\n"
    commit(owner, preview(owner, "customers", content)["id"])
    again = preview(owner, "customers", content)
    assert again["previously_imported_at"] is not None
    assert statuses(again) == ["duplicate"]


def test_template_has_headers_only(owner: TestClient) -> None:
    response = owner.get(f"{IMPORTS}/customers/template.csv")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert response.content.startswith(b"\xef\xbb\xbfName,Phone")
    assert response.content.count(b"\n") == 1


# ---- products -------------------------------------------------------------------------------


def test_products_from_excel_with_rupees_gst_and_opening_stock(owner: TestClient) -> None:
    create_product(owner, name="Old Bulb", sku="B-1")
    data = preview(
        owner,
        "products",
        xlsx(
            [
                ["Item Name", "Item Code", "Sale Price", "GST %", "HSN", "Unit", "Opening Stock"],
                ["LED Bulb 12W", "B-12", "₹1,250.50", "18%", "8539", "pcs", 40],
                ["Wiring labour", None, 350, 18, "998719", "hr", None],
                ["Another bulb", "b-1", 99, 0, None, None, None],  # SKU already used
                ["Free gift", None, -5, 0, None, None, None],  # negative price
            ]
        ),
        filename="items.xlsx",
    )
    assert statuses(data) == ["ready", "ready", "duplicate", "error"]
    commit(owner, data["id"])

    products = owner.get("/api/v1/products", params={"q": "LED"}).json()["data"]
    bulb = products[0]
    assert (bulb["price"], bulb["tax_rate"], bulb["track_stock"]) == ("1250.50", "18.00", True)
    ledger = owner.get(f"/api/v1/inventory/{bulb['id']}/transactions").json()["data"]
    # Opening stock is the normal opening-stock entry, not a made-up purchase.
    assert [(t["movement"], t["quantity"]) for t in ledger] == [("OPENING", "40")]


def test_service_with_stock_is_a_row_error(owner: TestClient) -> None:
    data = preview(owner, "products", "Name,Type,Price,Track stock\nRepair,service,200,yes\n")
    assert data["rows"][0]["errors"][0]["message"] == "Services don't have stock"


def test_staff_cannot_import_products_or_set_cost(
    owner: TestClient, make_client: Callable[[], TestClient]
) -> None:
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    assert upload(staff, "products", "Name,Price\nBulb,10\n").status_code == 403
    assert staff.get(f"{IMPORTS}/products/template.csv").status_code == 403
    assert staff.get(IMPORTS, params={"kind": "products"}).status_code == 403
    # Staff can add customers, so they can import them.
    batch = preview(staff, "customers", "Name\nRavi Kumar\n")
    assert commit(staff, batch["id"])["created_count"] == 1
    # The owner's product preview can't be committed by staff either.
    owner_batch = preview(owner, "products", "Name,Price\nBulb,10\n")
    assert staff.post(f"{IMPORTS}/{owner_batch['id']}/commit").status_code == 403


def test_cost_price_needs_purchase_permission(
    owner: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.permissions import Permission
    from app.services.context import TenantContext

    data = preview(owner, "products", "Name,Price,Cost price\nBulb,10,6\n")
    assert statuses(data) == ["ready"]  # owners can set it

    real_can = TenantContext.can
    monkeypatch.setattr(
        TenantContext,
        "can",
        lambda self, p: p != Permission.PURCHASES_MANAGE and real_can(self, p),
    )
    data = preview(owner, "products", "Name,Price,Cost price\nBulb 2,10,6\n")
    assert data["rows"][0]["errors"] == [
        {"field": "cost_price", "message": "Only owners can set cost prices"}
    ]


# ---- isolation & housekeeping ---------------------------------------------------------------


def test_another_business_cannot_see_or_commit_an_import(
    owner: TestClient, make_client: Callable[[], TestClient]
) -> None:
    data = preview(owner, "customers", "Name\nRavi Kumar\n")
    other = make_client()
    owner_with_business(other, "other@example.com", "Other Business")
    assert other.get(f"{IMPORTS}/{data['id']}").status_code == 404
    assert other.post(f"{IMPORTS}/{data['id']}/commit").status_code == 404
    assert other.get(IMPORTS).json()["data"] == []
    assert owner.get(f"{IMPORTS}/{data['id']}").json()["data"]["total_rows"] == 1


def test_cleanup_drops_old_previews_and_old_rows(owner: TestClient, db_session: Session) -> None:
    done = preview(owner, "customers", "Name\nRavi Kumar\n")
    commit(owner, done["id"])
    stale = preview(owner, "customers", "Name\nAsha Traders\n")
    fresh = preview(owner, "customers", "Name\nNisha Traders\n")
    long_ago = utc_now() - timedelta(days=10)
    db_session.execute(
        update(ImportBatch)
        .where(ImportBatch.id.in_([done["id"], stale["id"]]))
        .values(created_at=long_ago, committed_at=None)
    )
    db_session.execute(
        update(ImportBatch).where(ImportBatch.id == done["id"]).values(committed_at=long_ago)
    )
    db_session.commit()

    assert run_cleanup(db_session).import_previews == 1
    remaining = {str(b.id): b for b in db_session.scalars(select(ImportBatch))}
    assert set(remaining) == {done["id"], fresh["id"]}
    assert remaining[done["id"]].rows == []  # the summary stays, the copied rows go
    assert remaining[fresh["id"]].rows != []


def test_xlsx_zip_bombs_are_refused_before_opening() -> None:
    import zipfile

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("xl/sharedStrings.xml", b"a" * (50 * 1024 * 1024))
    data = buffer.getvalue()
    assert len(data) < 2 * 1024 * 1024
    with pytest.raises(SpreadsheetError, match="too large once opened"):
        read_spreadsheet("bomb.xlsx", data)
