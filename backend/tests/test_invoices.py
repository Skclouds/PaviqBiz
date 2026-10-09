import io
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from tests.helpers import create_customer, create_product, join_as_staff, owner_with_business

SALES = "/api/v1/sales"
ORG = "/api/v1/organizations/current"
MH_GSTIN = "27ABCDE1234F1Z5"  # Maharashtra
KA_GSTIN = "29PQRST6789K1Z2"  # Karnataka


def setup_business(client: TestClient, **fields: Any) -> None:
    response = client.patch(ORG, json=fields)
    assert response.status_code == 200, response.text


def sale(client: TestClient, **body: Any) -> dict[str, Any]:
    body.setdefault(
        "items",
        [{"description": "Wiring work", "unit_price": "1000", "quantity": 1, "tax_rate": 18}],
    )
    response = client.post(SALES, json=body)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def pdf_text(content: bytes) -> str:
    reader = PdfReader(io.BytesIO(content))
    return "\n".join(page.extract_text() for page in reader.pages)


def check_codes(data: dict[str, Any]) -> list[str]:
    return [c["code"] for c in data["invoice_checks"]]


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    owner_with_business(client, "owner@example.com")
    setup_business(
        client,
        address="12 MG Road",
        city="Pune",
        state="Maharashtra",
        gstin=MH_GSTIN,
        bank_details="HDFC Bank · A/c 50100012345678 · IFSC HDFC0001234 · UPI sharma@hdfc",
        invoice_terms="Goods once sold will not be taken back.",
    )
    return client


def test_registered_customer_in_another_state_pays_igst(owner: TestClient) -> None:
    acme = create_customer(owner, name="Acme Bengaluru", gstin=KA_GSTIN, state="Karnataka")
    bulb = create_product(owner, name="LED Bulb", price="100", tax_rate="18", hsn_code="8539")
    data = sale(owner, customer_id=acme["id"], items=[{"product_id": bulb["id"], "quantity": 3}])

    assert (data["place_of_supply"], data["place_of_supply_label"]) == ("29", "29 - Karnataka")
    assert (data["supply_type"], data["invoice_title"]) == ("INTER", "Tax Invoice")
    line = data["items"][0]
    assert line["hsn_code"] == "8539"  # copied from the product
    assert (line["igst_amount"], line["cgst_amount"], line["sgst_amount"]) == (
        "54.00",
        "0.00",
        "0.00",
    )
    assert (data["igst_total"], data["tax_total"], data["total"]) == ("54.00", "54.00", "354.00")
    assert data["seller"]["gstin"] == MH_GSTIN
    assert data["buyer"]["gstin"] == KA_GSTIN
    assert data["invoice_checks"] == []


def test_counter_sale_in_own_state_splits_cgst_sgst(owner: TestClient) -> None:
    data = sale(
        owner,
        items=[{"description": "Cable tie", "unit_price": "0.50", "quantity": 1, "tax_rate": 18}],
    )
    # GST 0.09 → CGST 0.05 + SGST 0.04 (half rounded up, the rest): always adds up.
    assert (data["place_of_supply"], data["supply_type"]) == ("27", "INTRA")
    assert (data["cgst_total"], data["sgst_total"], data["tax_total"]) == ("0.05", "0.04", "0.09")
    assert data["state_tax_name"] == "SGST"
    assert data["buyer"] is None


def test_utgst_for_a_business_in_chandigarh(client: TestClient) -> None:
    owner_with_business(client, "chd@example.com")
    setup_business(client, state="Chandigarh")
    data = sale(client)
    assert (data["place_of_supply"], data["state_tax_name"]) == ("04", "UTGST")


def test_place_of_supply_can_be_set_and_is_validated(owner: TestClient) -> None:
    shipped = sale(owner, place_of_supply="24")  # goods delivered to Gujarat
    assert (shipped["supply_type"], shipped["igst_total"]) == ("INTER", "180.00")
    bad = owner.post(
        SALES,
        json={
            "place_of_supply": "99",
            "items": [{"description": "x", "unit_price": 1, "quantity": 1}],
        },
    )
    assert bad.status_code == 422
    assert bad.json()["error"]["details"][0]["field"] == "place_of_supply"


def test_hsn_on_a_line_overrides_the_product_and_is_validated(owner: TestClient) -> None:
    fan = create_product(owner, name="Fan", price="1000", hsn_code="8414")
    data = sale(owner, items=[{"product_id": fan["id"], "quantity": 1, "hsn_code": "84145100"}])
    assert data["items"][0]["hsn_code"] == "84145100"
    bad = owner.post(
        SALES, json={"items": [{"product_id": fan["id"], "quantity": 1, "hsn_code": "84A"}]}
    )
    assert bad.json()["error"]["details"][0]["field"] == "items.0.hsn_code"


def test_issued_invoices_keep_their_details(owner: TestClient) -> None:
    ravi = create_customer(owner, name="Ravi Kumar", state="Maharashtra", address="Old address")
    first = sale(owner, customer_id=ravi["id"])
    # The business and the customer change later…
    setup_business(owner, name="Sharma Electricals Pvt Ltd", address="New HQ")
    owner.patch(f"/api/v1/customers/{ravi['id']}", json={"address": "New address"})
    again = owner.get(f"{SALES}/{first['id']}").json()["data"]
    # …but the issued invoice still shows what was true when it was issued.
    assert again["seller"]["name"] == "Sharma Traders"
    assert again["seller"]["address"] == "12 MG Road"
    assert again["buyer"]["address"] == "Old address"

    # Editing the sale re-issues it with current details (same number).
    edited = owner.put(
        f"{SALES}/{first['id']}",
        json={
            "customer_id": ravi["id"],
            "items": [{"description": "Wiring", "unit_price": 500, "quantity": 1}],
        },
    ).json()["data"]
    assert (edited["invoice_number"], edited["seller"]["address"]) == (
        first["invoice_number"],
        "New HQ",
    )
    assert edited["buyer"]["address"] == "New address"


def test_invoice_prefix_applies_to_new_sales_only(owner: TestClient) -> None:
    first = sale(owner)
    assert first["invoice_number"] == "S-0001"
    setup_business(owner, invoice_prefix="26-27/")
    second = sale(owner)
    assert second["invoice_number"] == "26-27/0002"
    assert owner.get(f"{SALES}/{first['id']}").json()["data"]["invoice_number"] == "S-0001"
    found = owner.get(SALES, params={"q": "26-27/0002"}).json()["data"]
    assert [s["id"] for s in found] == [second["id"]]

    for bad in ("INV1", "TOO-LONG-1", "IN V-"):
        response = owner.patch(ORG, json={"invoice_prefix": bad})
        assert response.status_code == 422, bad


def test_invoice_checks_guide_the_owner(client: TestClient) -> None:
    owner_with_business(client, "new@example.com")
    data = sale(client)  # no state, no GSTIN, charging GST
    assert check_codes(data) == ["SELLER_STATE_MISSING", "SELLER_GSTIN_MISSING"]
    assert data["invoice_title"] == "Invoice"

    setup_business(client, state="Maharashtra", gstin=MH_GSTIN)
    shop = create_customer(client, name="Shop", gstin=KA_GSTIN)
    b2b = sale(client, customer_id=shop["id"])  # registered buyer, line without HSN
    assert check_codes(b2b) == ["HSN_MISSING"]

    big = sale(client, items=[{"description": "Inverter", "unit_price": "60000", "quantity": 1}])
    assert check_codes(big) == ["BUYER_DETAILS_REQUIRED"]  # ₹50,000+ to a walk-in

    cancelled = client.post(f"{SALES}/{big['id']}/cancel", json={"reason": "Mistake"}).json()[
        "data"
    ]
    assert cancelled["invoice_checks"] == []


def test_invoice_pdf(owner: TestClient) -> None:
    acme = create_customer(owner, name="Acme Bengaluru", gstin=KA_GSTIN, state="Karnataka")
    bulb = create_product(owner, name="LED Bulb", price="100", tax_rate="18", hsn_code="8539")
    data = sale(owner, customer_id=acme["id"], items=[{"product_id": bulb["id"], "quantity": 3}])

    response = owner.get(f"{SALES}/{data['id']}/invoice.pdf")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"] == 'inline; filename="Invoice-S-0001.pdf"'
    assert response.headers["cache-control"] == "private, no-store"
    text = pdf_text(response.content)
    for expected in (
        "TAX INVOICE",
        "S-0001",
        "Sharma Traders",
        MH_GSTIN,
        "Acme Bengaluru",
        KA_GSTIN,
        "29 - Karnataka",
        "Reverse charge",
        "8539",
        "IGST",
        "354.00",
        "Rupees Three Hundred Fifty-Four Only",
        "HDFC0001234",
        "Goods once sold",
        "Authorised signatory",
        "Page 1 of 1",
    ):
        assert expected in text, expected
    assert "CGST" not in text

    download = owner.get(f"{SALES}/{data['id']}/invoice.pdf", params={"download": "true"})
    assert download.headers["content-disposition"].startswith("attachment;")


def test_cancelled_invoice_pdf_is_marked(owner: TestClient) -> None:
    data = sale(owner)
    owner.post(f"{SALES}/{data['id']}/cancel", json={"reason": "Customer changed mind"})
    text = pdf_text(owner.get(f"{SALES}/{data['id']}/invoice.pdf").content)
    assert "CANCELLED" in text
    assert "This invoice was cancelled" in text


def test_long_invoices_span_pages(owner: TestClient) -> None:
    items = [
        {"description": f"Item number {i}", "unit_price": "10", "quantity": 1, "tax_rate": 5}
        for i in range(60)
    ]
    data = sale(owner, items=items)
    text = pdf_text(owner.get(f"{SALES}/{data['id']}/invoice.pdf").content)
    assert "Page 2 of" in text
    assert "Item number 59" in text


def test_payment_receipts(owner: TestClient) -> None:
    ravi = create_customer(owner, name="Ravi Kumar")
    data = sale(owner, customer_id=ravi["id"])  # ₹1,180
    for amount in ("500", "300"):
        owner.post(
            f"{SALES}/{data['id']}/payments",
            json={"amount": amount, "method": "UPI", "reference": "UPI123"},
        )
    payments = owner.get(f"{SALES}/{data['id']}").json()["data"]["payments"]

    second = owner.get(f"/api/v1/payments/{payments[1]['id']}/receipt.pdf")
    assert second.headers["content-disposition"] == 'inline; filename="Receipt-S-0001-2.pdf"'
    text = pdf_text(second.content)
    for expected in ("PAYMENT RECEIPT", "S-0001/2", "Ravi Kumar", "300.00", "UPI123",
                     "Rupees Three Hundred Only", "800.00", "380.00"):  # fmt: skip
        assert expected in text, expected

    owner.post(f"/api/v1/payments/{payments[0]['id']}/void", json={"reason": "Bounced"})
    voided = pdf_text(owner.get(f"/api/v1/payments/{payments[0]['id']}/receipt.pdf").content)
    assert "VOIDED" in voided and "This payment was voided" in voided


def test_staff_can_download_documents(make_client: Callable[[], TestClient]) -> None:
    owner = make_client()
    owner_with_business(owner, "boss@example.com")
    staff = make_client()
    join_as_staff(owner, staff, "staff@example.com")
    data = sale(owner, payment={"method": "CASH"})
    assert staff.get(f"{SALES}/{data['id']}/invoice.pdf").status_code == 200
    payment_id = data["payments"][0]["id"]
    assert staff.get(f"/api/v1/payments/{payment_id}/receipt.pdf").status_code == 200
    # Invoice settings are business settings: owners only.
    assert staff.patch(ORG, json={"invoice_prefix": "X-"}).status_code == 403


def test_gst_reports_use_the_stored_split(owner: TestClient) -> None:
    acme = create_customer(owner, name="Acme Bengaluru", gstin=KA_GSTIN, state="Karnataka")
    bulb = create_product(
        owner, name="LED Bulb", price="100", tax_rate="18", hsn_code="8539", unit="pcs"
    )
    sale(
        owner, customer_id=acme["id"], items=[{"product_id": bulb["id"], "quantity": 3}]
    )  # B2B IGST
    sale(owner, items=[{"product_id": bulb["id"], "quantity": 2}])  # B2C intra
    today = owner.get(f"{SALES}/summary").json()  # just to be sure the API is up
    assert today
    from app.utils.money import business_today

    rng = {"date_from": business_today().isoformat(), "date_to": business_today().isoformat()}

    def report(group: str) -> dict[str, Any]:
        response = owner.get("/api/v1/reports/sales", params={**rng, "group_by": group})
        assert response.status_code == 200, response.text
        data: dict[str, Any] = response.json()["data"]
        return data

    rate = report("gst_rate")["rows"]
    assert [(r["rate"], r["taxable"], r["cgst"], r["sgst"], r["igst"]) for r in rate] == [
        ("18", "500.00", "18.00", "18.00", "54.00")
    ]
    b2b = report("gst_b2b")
    assert [(r["gstin"], r["invoice"], r["pos"], r["igst"]) for r in b2b["rows"]] == [
        (KA_GSTIN, "S-0001", "29 - Karnataka", "54.00")
    ]
    assert "value" not in b2b["totals"]  # repeats per rate row: not totalled
    b2c = report("gst_b2c")["rows"]
    assert [(r["pos"], r["type"], r["cgst"], r["sgst"]) for r in b2c] == [
        ("27 - Maharashtra", "Intra-state", "18.00", "18.00")
    ]
    hsn = report("gst_hsn")["rows"]
    assert [(r["type"], r["hsn"], r["quantity"], r["taxable"]) for r in hsn] == [
        ("B2B", "8539", "3", "300.00"),
        ("B2C", "8539", "2", "200.00"),
    ]


def test_devanagari_names_print_with_a_devanagari_font(owner: TestClient) -> None:
    """Phase 18: names and items typed in Hindi/Marathi use a Devanagari font in the PDF."""
    from app.documents.base import devanagari_font

    if devanagari_font() is None:
        pytest.skip("No Devanagari font installed on this machine")
    ravi = create_customer(owner, name="रवि कुमार ट्रेडर्स")
    data = sale(
        owner,
        customer_id=ravi["id"],
        items=[{"description": "साखर (१ किलो) Sugar", "unit_price": "45", "quantity": 2}],
    )
    response = owner.get(f"{SALES}/{data['id']}/invoice.pdf")
    assert response.status_code == 200
    reader = PdfReader(io.BytesIO(response.content))
    fonts: set[str] = set()
    for page in reader.pages:
        resources = page["/Resources"].get_object()
        for font in resources["/Font"].get_object().values():  # type: ignore[index]
            fonts.add(str(font.get_object()["/BaseFont"]))
    assert any("Lohit" in f or "Nirmala" in f or "Noto" in f for f in fonts), fonts
    assert "Sugar" in pdf_text(response.content)  # Latin text still in the regular font


def test_devanagari_words_are_shaped_as_whole_words() -> None:
    """ReportLab shapes a paragraph only when its base font is shapable, and shapes each word with
    one font: so Devanagari words (with their punctuation) go entirely into the Devanagari font."""
    from reportlab.pdfbase import pdfmetrics

    from app.documents.base import SHAPING, devanagari_font, escape, fonts, styles

    font = devanagari_font()
    if font is None:
        pytest.skip("No Devanagari font installed on this machine")
    assert escape("साखर (१ किलो) Sugar & Co") == (
        f'<font name="{font}">साखर</font> <font name="{font}">(१</font> '
        f'<font name="{font}">किलो)</font> Sugar &amp; Co'
    )
    assert escape("Plain <b>") == "Plain &lt;b&gt;"
    if SHAPING and fonts().regular == "PB-Regular":
        assert styles()["base"].shaping == 1
        assert pdfmetrics.getFont(fonts().regular).shapable
        assert pdfmetrics.getFont(font).shapable
